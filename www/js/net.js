// Local Wi-Fi co-op: WebRTC data channel, paired by scanning QR codes.
// No internet and no server: only local network addresses are exchanged.

function gather(pc) {
  return new Promise(res => {
    if (pc.iceGatheringState === 'complete') { res(); return; }
    const t = setTimeout(res, 3000);
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); }
    });
  });
}

// Shrink an SDP to the few values a data-channel link needs, so it fits in a QR code.
export function encode(sdp, type) {
  const get = re => (sdp.match(re) || [])[1];
  const ufrag = get(/a=ice-ufrag:(\S+)/), pwd = get(/a=ice-pwd:(\S+)/), fp = get(/a=fingerprint:sha-256 (\S+)/i);
  if (!ufrag || !pwd || !fp) throw new Error('bad sdp');
  const cands = [];
  for (const m of sdp.matchAll(/a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ (?:host|srflx)/gi)) {
    const c = m[1] + ',' + m[2];
    if (!cands.includes(c)) cands.push(c);
  }
  const fpB64 = btoa(String.fromCharCode(...fp.split(':').map(h => parseInt(h, 16))));
  return ['PS1', type, ufrag, pwd, fpB64, cands.join(';')].join('|');
}

export function decode(code, expect) {
  const p = String(code).trim().split('|');
  if (p.length < 6 || p[0] !== 'PS1' || p[1] !== expect) throw new Error('wrong code');
  const fp = [...atob(p[4])].map(c => c.charCodeAt(0).toString(16).padStart(2, '0').toUpperCase()).join(':');
  const cands = p[5] ? p[5].split(';').filter(Boolean) : [];
  const lines = [
    'v=0', `o=- ${Date.now()} 2 IN IP4 127.0.0.1`, 's=-', 't=0 0',
    'a=group:BUNDLE 0', 'a=msid-semantic: WMS',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0',
    ...cands.map((c, i) => { const [ip, port] = c.split(','); return `a=candidate:${i + 1} 1 udp ${2122260223 - i} ${ip} ${port} typ host generation 0`; }),
    `a=ice-ufrag:${p[2]}`, `a=ice-pwd:${p[3]}`, 'a=ice-options:trickle',
    `a=fingerprint:sha-256 ${fp}`, `a=setup:${expect === 'O' ? 'actpass' : 'active'}`,
    'a=mid:0', 'a=sctp-port:5000', 'a=max-message-size:262144',
  ];
  return lines.join('\r\n') + '\r\n';
}

export class Link {
  constructor() { this.pc = null; this.dc = null; this.role = null; this.open = false; this.handlers = {}; this.onmsg = null; }
  on(ev, fn) { (this.handlers[ev] = this.handlers[ev] || []).push(fn); }
  emit(ev, d) { (this.handlers[ev] || []).forEach(f => f(d)); }

  _pc() {
    const pc = new RTCPeerConnection({ iceServers: [] });
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      if ((s === 'failed' || s === 'disconnected' || s === 'closed') && this.open) { this.open = false; this.emit('down'); }
    };
    this.pc = pc;
    return pc;
  }
  _wire(dc) {
    this.dc = dc;
    dc.onopen = () => { this.open = true; this.emit('up'); };
    dc.onclose = () => { if (this.open) { this.open = false; this.emit('down'); } };
    dc.onmessage = e => {
      let m; try { m = JSON.parse(e.data); } catch (err) { return; }
      if (this.onmsg) this.onmsg(m);
      this.emit('msg', m);
    };
  }
  async host() {
    this.close(); this.role = 'host';
    const pc = this._pc();
    this._wire(pc.createDataChannel('ps', { ordered: true }));
    await pc.setLocalDescription(await pc.createOffer());
    await gather(pc);
    return encode(pc.localDescription.sdp, 'O');
  }
  async join(code) {
    const sdp = decode(code, 'O');
    this.close(); this.role = 'guest';
    const pc = this._pc();
    pc.ondatachannel = e => this._wire(e.channel);
    await pc.setRemoteDescription({ type: 'offer', sdp });
    await pc.setLocalDescription(await pc.createAnswer());
    await gather(pc);
    return encode(pc.localDescription.sdp, 'A');
  }
  async accept(code) {
    if (!this.pc) throw new Error('not hosting');
    await this.pc.setRemoteDescription({ type: 'answer', sdp: decode(code, 'A') });
  }
  send(m) { if (this.dc && this.dc.readyState === 'open') { try { this.dc.send(JSON.stringify(m)); } catch (e) { /* ignore */ } } }
  close() {
    const wasOpen = this.open;
    this.open = false;
    try { if (this.dc) this.dc.close(); } catch (e) { /* ignore */ }
    try { if (this.pc) this.pc.close(); } catch (e) { /* ignore */ }
    this.dc = null; this.pc = null; this.role = null;
    if (wasOpen) this.emit('down');
  }
}
