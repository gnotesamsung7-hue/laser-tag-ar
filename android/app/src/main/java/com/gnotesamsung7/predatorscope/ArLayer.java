package com.gnotesamsung7.predatorscope;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Rect;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.media.Image;
import android.opengl.GLES20;
import android.opengl.GLSurfaceView;
import android.os.SystemClock;
import android.view.View;
import android.webkit.WebView;

import com.google.ar.core.ArCoreApk;
import com.google.ar.core.AugmentedImage;
import com.google.ar.core.AugmentedImageDatabase;
import com.google.ar.core.Camera;
import com.google.ar.core.Config;
import com.google.ar.core.Coordinates2d;
import com.google.ar.core.Frame;
import com.google.ar.core.Plane;
import com.google.ar.core.Session;
import com.google.ar.core.TrackingState;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.face.Face;
import com.google.mlkit.vision.face.FaceDetection;
import com.google.mlkit.vision.face.FaceDetector;
import com.google.mlkit.vision.face.FaceDetectorOptions;

import java.io.InputStream;
import java.util.List;

import javax.microedition.khronos.egl.EGLConfig;
import javax.microedition.khronos.opengles.GL10;

/**
 * Live room mapping with ARCore: draws the camera, tracks the phone in 3D, finds floors and walls,
 * tracks the printed portal and anchor markers, and spots faces with ML Kit (offline).
 * Sends everything to the game page as small JSON messages.
 */
class ArLayer implements GLSurfaceView.Renderer {
    static final int REQ_AR = 8;

    private final MainActivity act;
    private final WebView web;
    final GLSurfaceView gl;
    private final BackgroundRenderer bg = new BackgroundRenderer();
    private final FaceDetector faces;

    private Session session;
    private volatile boolean running = false;
    private boolean installAsked = false;
    boolean waitingInstall = false;
    private volatile boolean faceBusy = false;
    private volatile boolean geometryChanged = true;
    private int viewW = 1, viewH = 1, imageRotation = 90;
    private long lastSend = 0, lastPlanes = 0, lastFaces = 0;

    ArLayer(MainActivity act, WebView web) {
        this.act = act;
        this.web = web;
        gl = new GLSurfaceView(act);
        gl.setPreserveEGLContextOnPause(true);
        gl.setEGLContextClientVersion(2);
        gl.setEGLConfigChooser(8, 8, 8, 8, 16, 0);
        gl.setRenderer(this);
        gl.setRenderMode(GLSurfaceView.RENDERMODE_CONTINUOUSLY);
        gl.setVisibility(View.GONE);
        faces = FaceDetection.getClient(new FaceDetectorOptions.Builder()
                .setPerformanceMode(FaceDetectorOptions.PERFORMANCE_MODE_FAST)
                .setMinFaceSize(0.08f)
                .build());
    }

    /** "supported", "unsupported" or "unknown". Safe to call from any thread. */
    static String status(Context c) {
        try {
            ArCoreApk.Availability a = ArCoreApk.getInstance().checkAvailability(c);
            if (a.isSupported()) return "supported";
            if (a.isTransient() || a.isUnknown()) return "unknown";
            return "unsupported";
        } catch (Exception e) {
            return "unsupported";
        }
    }

    private void report(String s) { send("window.PS_AR && PS_AR.status('" + s + "')"); }

    private void send(String js) { act.runOnUiThread(() -> web.evaluateJavascript(js, null)); }

    /** Call on the UI thread. Reports back with PS_AR.status(...). */
    void start() {
        if (running) { report("ok"); return; }
        if (act.checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            act.requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_AR);
            return;
        }
        try {
            if (session == null) {
                ArCoreApk.InstallStatus st = ArCoreApk.getInstance().requestInstall(act, !installAsked);
                if (st == ArCoreApk.InstallStatus.INSTALL_REQUESTED) {
                    installAsked = true;
                    waitingInstall = true;
                    report("install");
                    return;
                }
                session = new Session(act);
                Config cfg = new Config(session);
                cfg.setPlaneFindingMode(Config.PlaneFindingMode.HORIZONTAL_AND_VERTICAL);
                cfg.setUpdateMode(Config.UpdateMode.LATEST_CAMERA_IMAGE);
                cfg.setFocusMode(Config.FocusMode.AUTO);
                cfg.setLightEstimationMode(Config.LightEstimationMode.DISABLED);
                cfg.setAugmentedImageDatabase(markerDatabase(session));
                session.configure(cfg);
                imageRotation = sensorRotation();
            }
            session.resume();
            gl.setVisibility(View.VISIBLE);
            gl.onResume();
            geometryChanged = true;
            running = true;
            report("ok");
        } catch (Exception e) {
            closeSession();
            report("error");
        }
    }

    void onPermission(boolean granted) {
        if (granted) start();
        else report("denied");
    }

    void stop() {
        running = false;
        gl.onPause();
        gl.setVisibility(View.GONE);
        try { if (session != null) session.pause(); } catch (Exception ignored) { }
    }

    void pause() {
        if (!running) return;
        gl.onPause();
        try { session.pause(); } catch (Exception ignored) { }
    }

    void resume() {
        if (waitingInstall) { waitingInstall = false; return; } // the game tries again next hunt
        if (!running || session == null) return;
        try {
            session.resume();
            gl.onResume();
        } catch (Exception e) {
            running = false;
            report("error");
        }
    }

    void destroy() {
        running = false;
        closeSession();
        try { faces.close(); } catch (Exception ignored) { }
    }

    private void closeSession() {
        try { if (session != null) session.close(); } catch (Exception ignored) { }
        session = null;
    }

    /** The printed markers (same PNGs as the A4 sheets, from assets/www/markers), with their real width in meters. */
    private AugmentedImageDatabase markerDatabase(Session s) {
        AugmentedImageDatabase db = new AugmentedImageDatabase(s);
        String[] names = {"portal-A", "portal-B", "portal-C", "portal-D", "anchor"};
        float[] widths = {0.135f, 0.135f, 0.135f, 0.135f, 0.18f};
        for (int i = 0; i < names.length; i++) {
            try (InputStream in = act.getAssets().open("www/markers/" + names[i] + ".png")) {
                Bitmap bmp = BitmapFactory.decodeStream(in);
                db.addImage(names[i], bmp, widths[i]);
            } catch (Exception ignored) {
                // A marker ARCore can't use is skipped; the others still work.
            }
        }
        return db;
    }

    private int sensorRotation() {
        try {
            CameraManager cm = (CameraManager) act.getSystemService(Context.CAMERA_SERVICE);
            CameraCharacteristics cc = cm.getCameraCharacteristics(session.getCameraConfig().getCameraId());
            Integer o = cc.get(CameraCharacteristics.SENSOR_ORIENTATION);
            return o == null ? 90 : o; // the app is locked to portrait
        } catch (Exception e) {
            return 90;
        }
    }

    // ---------- GL thread ----------
    @Override
    public void onSurfaceCreated(GL10 unused, EGLConfig config) {
        GLES20.glClearColor(0f, 0f, 0f, 1f);
        bg.create();
    }

    @Override
    public void onSurfaceChanged(GL10 unused, int width, int height) {
        GLES20.glViewport(0, 0, width, height);
        viewW = width;
        viewH = height;
        geometryChanged = true;
    }

    @Override
    public void onDrawFrame(GL10 unused) {
        GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT | GLES20.GL_DEPTH_BUFFER_BIT);
        Session s = session;
        if (s == null || !running) return;
        try {
            if (geometryChanged) {
                s.setCameraTextureName(bg.textureId);
                s.setDisplayGeometry(0, viewW, viewH);
                geometryChanged = false;
            }
            Frame frame = s.update();
            bg.draw(frame);
            long now = SystemClock.uptimeMillis();
            if (now - lastSend >= 33) {
                lastSend = now;
                boolean planes = now - lastPlanes >= 500;
                if (planes) lastPlanes = now;
                send("window.PS_AR && PS_AR.frame(" + frameJson(s, frame, planes) + ")");
            }
            if (!faceBusy && now - lastFaces >= 250) {
                lastFaces = now;
                detectFaces(frame);
            }
        } catch (Throwable ignored) {
            // A missed frame is fine; the next one tries again.
        }
    }

    private static void appendFloats(StringBuilder sb, float[] a) {
        sb.append('[');
        for (int i = 0; i < a.length; i++) {
            if (i > 0) sb.append(',');
            sb.append(a[i]);
        }
        sb.append(']');
    }

    private String frameJson(Session s, Frame frame, boolean withPlanes) {
        Camera cam = frame.getCamera();
        float[] view = new float[16], proj = new float[16];
        cam.getViewMatrix(view, 0);
        cam.getProjectionMatrix(proj, 0, 0.02f, 400f);
        StringBuilder sb = new StringBuilder(1024);
        sb.append("{\"tr\":").append(cam.getTrackingState() == TrackingState.TRACKING ? 1 : 0);
        sb.append(",\"v\":");
        appendFloats(sb, view);
        sb.append(",\"p\":");
        appendFloats(sb, proj);
        boolean firstImg = true;
        float[] im = new float[16];
        for (AugmentedImage ai : frame.getUpdatedTrackables(AugmentedImage.class)) {
            if (ai.getTrackingState() != TrackingState.TRACKING
                    || ai.getTrackingMethod() != AugmentedImage.TrackingMethod.FULL_TRACKING) continue;
            ai.getCenterPose().toMatrix(im, 0);
            sb.append(firstImg ? ",\"im\":[" : ",");
            firstImg = false;
            sb.append("{\"n\":\"").append(ai.getName()).append("\",\"m\":");
            appendFloats(sb, im);
            sb.append('}');
        }
        if (!firstImg) sb.append(']');
        if (withPlanes) {
            sb.append(",\"pl\":[");
            boolean first = true;
            float[] m = new float[16];
            for (Plane p : s.getAllTrackables(Plane.class)) {
                if (p.getTrackingState() != TrackingState.TRACKING || p.getSubsumedBy() != null) continue;
                String type;
                if (p.getType() == Plane.Type.VERTICAL) type = "w";
                else if (p.getType() == Plane.Type.HORIZONTAL_UPWARD_FACING) type = "f";
                else continue;
                p.getCenterPose().toMatrix(m, 0);
                if (!first) sb.append(',');
                first = false;
                sb.append("{\"id\":").append(System.identityHashCode(p))
                        .append(",\"t\":\"").append(type).append("\",\"m\":");
                appendFloats(sb, m);
                sb.append(",\"x\":").append(p.getExtentX()).append(",\"z\":").append(p.getExtentZ()).append('}');
            }
            sb.append(']');
        }
        sb.append('}');
        return sb.toString();
    }

    /** Spots faces on the camera image and sends their boxes in screen coordinates (0..1). */
    private void detectFaces(Frame frame) {
        final Image img;
        try {
            img = frame.acquireCameraImage();
        } catch (Exception e) {
            return;
        }
        final int w = img.getWidth(), h = img.getHeight(), rot = imageRotation;
        final float[] q = new float[6];
        try {
            frame.transformCoordinates2d(Coordinates2d.IMAGE_PIXELS, new float[]{0, 0, w, 0, 0, h},
                    Coordinates2d.VIEW_NORMALIZED, q);
        } catch (Exception e) {
            img.close();
            return;
        }
        faceBusy = true;
        try {
            faces.process(InputImage.fromMediaImage(img, rot)).addOnCompleteListener(task -> {
                StringBuilder sb = new StringBuilder("[");
                if (task.isSuccessful()) {
                    List<Face> list = task.getResult();
                    boolean first = true;
                    for (Face f : list) {
                        Rect r = f.getBoundingBox();
                        float[] box = toView(r, rot, w, h, q);
                        if (box == null) continue;
                        if (!first) sb.append(',');
                        first = false;
                        appendFloats(sb, box);
                    }
                }
                sb.append(']');
                img.close();
                faceBusy = false;
                send("window.PS_AR && PS_AR.faces(" + sb + ")");
            });
        } catch (Exception e) {
            img.close();
            faceBusy = false;
        }
    }

    /** Upright ML Kit box -> camera image pixels -> screen 0..1, as [x, y, w, h]. */
    private static float[] toView(Rect r, int rot, int w, int h, float[] q) {
        float[][] corners = {{r.left, r.top}, {r.right, r.top}, {r.left, r.bottom}, {r.right, r.bottom}};
        float minX = 2, minY = 2, maxX = -1, maxY = -1;
        for (float[] c : corners) {
            float u = c[0], v = c[1], x, y;
            switch (rot) {
                case 90: x = v; y = h - u; break;
                case 180: x = w - u; y = h - v; break;
                case 270: x = w - v; y = u; break;
                default: x = u; y = v;
            }
            float sx = q[0] + (q[2] - q[0]) * x / w + (q[4] - q[0]) * y / h;
            float sy = q[1] + (q[3] - q[1]) * x / w + (q[5] - q[1]) * y / h;
            minX = Math.min(minX, sx); maxX = Math.max(maxX, sx);
            minY = Math.min(minY, sy); maxY = Math.max(maxY, sy);
        }
        if (maxX <= 0 || maxY <= 0 || minX >= 1 || minY >= 1) return null;
        return new float[]{minX, minY, maxX - minX, maxY - minY};
    }
}
