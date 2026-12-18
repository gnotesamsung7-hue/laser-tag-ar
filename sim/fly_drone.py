"""Fly the Predator Scope Scout drone in MuJoCo: it takes off, hovers at a height and sweeps its turret.

Run:  python fly_drone.py                  (the drone alone)
      python fly_drone.py portal_table.xml (the portal table scene)
Add --test to run without a window and print a short report.
"""
import sys
import time
from pathlib import Path

import mujoco
import numpy as np

HERE = Path(__file__).resolve().parent
args = [a for a in sys.argv[1:] if not a.startswith('--')]
TEST = '--test' in sys.argv
model = mujoco.MjModel.from_xml_path(str(HERE / (args[0] if args else 'drone.xml')))
data = mujoco.MjData(model)

drone = model.body('scout').id
mass = model.body_subtreemass[drone]
hover = mass * 9.81 / 4  # thrust per rotor to float
mujoco.mj_forward(model, data)
target_z = data.sensor('pos').data[2] + 0.3
# Rotor spots (x, y) and spin direction (+1 / -1 yaw torque), same order as the actuators.
ROTORS = np.array([[-1, -1, 1], [1, -1, -1], [-1, 1, -1], [1, 1, 1]], dtype=float)


def controller(t):
    """Height hold + keep level (simple PD), turret sweeps left and right."""
    pos, q, w = data.sensor('pos').data, data.sensor('quat').data, data.sensor('gyro').data
    vz = data.qvel[2]
    roll = np.arctan2(2 * (q[0] * q[1] + q[2] * q[3]), 1 - 2 * (q[1] ** 2 + q[2] ** 2))  # about X
    pitch = np.arcsin(np.clip(2 * (q[0] * q[2] - q[3] * q[1]), -1, 1))                  # about Y
    up = hover + 2.0 * (target_z - pos[2]) - 0.8 * vz
    tx = -0.6 * roll - 0.05 * w[0]   # wanted turn about X: comes from rotors on +Y vs -Y
    ty = -0.6 * pitch - 0.05 * w[1]  # wanted turn about Y: comes from rotors on -X vs +X
    tz = -0.02 * w[2]                # stop spinning
    x, y, spin = ROTORS[:, 0], ROTORS[:, 1], ROTORS[:, 2]
    u = up + y * tx - x * ty + spin * tz
    data.ctrl[:4] = np.clip(u, 0, 1)
    data.ctrl[4] = 1.2 * np.sin(t * 0.8)


if TEST:
    heights, turret = [], []
    while data.time < 6:
        controller(data.time)
        mujoco.mj_step(model, data)
        if data.time > 3:
            heights.append(data.sensor('pos').data[2])
            turret.append(data.joint('turret_yaw').qpos[0])
    h = np.array(heights)
    tilt = np.degrees(np.arccos(np.clip(1 - 2 * (data.sensor('quat').data[1] ** 2 + data.sensor('quat').data[2] ** 2), -1, 1)))
    print(f'mass {mass * 1000:.0f} g | hover thrust {hover:.3f} N per rotor')
    print(f'height target {target_z:.3f} m | held {h.mean():.3f} m (range {h.min():.3f}-{h.max():.3f}) | tilt at end {tilt:.1f} deg')
    print(f'turret swept {np.degrees(min(turret)):.0f} to {np.degrees(max(turret)):.0f} deg')
else:
    import mujoco.viewer
    with mujoco.viewer.launch_passive(model, data) as v:
        while v.is_running():
            t0 = time.time()
            controller(data.time)
            mujoco.mj_step(model, data)
            v.sync()
            time.sleep(max(0, model.opt.timestep - (time.time() - t0)))
