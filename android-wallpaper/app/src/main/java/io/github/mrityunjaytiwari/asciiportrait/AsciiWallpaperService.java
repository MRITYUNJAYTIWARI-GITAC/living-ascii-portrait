package io.github.mrityunjaytiwari.asciiportrait;

import android.app.WallpaperManager;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.service.wallpaper.WallpaperService;
import android.util.Log;
import android.view.MotionEvent;
import android.view.SurfaceHolder;

import java.util.ArrayList;
import java.util.Random;

/**
 * Living ASCII Portrait as an Android live wallpaper.
 * Same motion as the website: breathing, flowing hair, blinking eyes that follow your finger,
 * characters that push away from your touch, and ripples on every tap or swipe.
 */
public class AsciiWallpaperService extends WallpaperService {

    private static final String TAG = "AsciiPortrait";

    @Override
    public Engine onCreateEngine() {
        return new AsciiEngine();
    }

    private final class AsciiEngine extends Engine {
        private static final float CW = 6f, CH = 10f;
        private static final int LUT_N = 64, BUCKETS = 16;
        private static final float ZOOM = 1.3f;      // how far to zoom in from the full portrait
        private static final float FOCUS_Y = 0.56f;  // face centre sits a little below the middle (clock space on top)
        private static final long FRAME_MS = 33;     // ~30 fps while visible
        private final float[] RESP = {0.92f, 1.72f, 0.42f, 0.24f, 0.24f, 0.92f, 0.6f};
        private final float[] MAXD = {0.027f, 0.046f, 0.010f, 0.008f, 0.008f, 0.027f, 0.018f};

        private final Handler handler = new Handler(Looper.getMainLooper());
        private final Runnable frameRunner = this::drawFrame;
        private final Random rnd = new Random();

        private PortraitData P;
        private boolean ready, visible, hardwareCanvas = true;
        private int sw, sh;
        private float dens = 1f, s0 = 1f, s1 = 1.3f;
        private float camS = 1f, camTx, camTy;

        private Bitmap atlas;
        private int atw, ath;
        private final Paint bmpPaint = new Paint(Paint.FILTER_BITMAP_FLAG);
        private final Paint vigPaint = new Paint();
        private final Rect src = new Rect();
        private final RectF dst = new RectF();

        private float[] dxA, dyA, vxA, vyA;
        private long startMs, lastNs;
        private double t;

        // pointer
        private float px = -1e4f, py = -1e4f, pActive, pSpeed;
        private boolean touching;
        private long lastMoveMs = -100000, lastRippleMs, lastDownMs = -100000;

        // eyes
        private float gx, gy, gtx, gty, lid;
        private double nextSacc = 14.0, nextBlink = 14.5, blinkAt = -1;
        private boolean dbl, dbld;

        // ripples: x, y, t0, speed, width, amp, boost, life, front, fade
        private final ArrayList<float[]> ripples = new ArrayList<>();

        @Override
        public void onCreate(SurfaceHolder holder) {
            super.onCreate(holder);
            setTouchEventsEnabled(true);
            dens = getResources().getDisplayMetrics().density;
            try {
                P = PortraitData.load(getAssets());
                dxA = new float[P.n];
                dyA = new float[P.n];
                vxA = new float[P.n];
                vyA = new float[P.n];
                ready = true;
            } catch (Exception e) {
                Log.e(TAG, "Could not load portrait data", e);
            }
            startMs = SystemClock.elapsedRealtime();
            lastNs = System.nanoTime();
        }

        @Override
        public void onDestroy() {
            super.onDestroy();
            handler.removeCallbacks(frameRunner);
            if (atlas != null) {
                atlas.recycle();
                atlas = null;
            }
        }

        @Override
        public void onSurfaceChanged(SurfaceHolder holder, int format, int width, int height) {
            super.onSurfaceChanged(holder, format, width, height);
            sw = width;
            sh = height;
            layout();
            drawFrame();
        }

        @Override
        public void onSurfaceDestroyed(SurfaceHolder holder) {
            super.onSurfaceDestroyed(holder);
            visible = false;
            handler.removeCallbacks(frameRunner);
        }

        @Override
        public void onVisibilityChanged(boolean v) {
            visible = v;
            if (v) {
                lastNs = System.nanoTime();
                drawFrame();
            } else {
                handler.removeCallbacks(frameRunner);
                touching = false;
            }
        }

        // ───────────── touch ─────────────
        @Override
        public void onTouchEvent(MotionEvent e) {
            if (!ready) return;
            long now = SystemClock.uptimeMillis();
            float x = e.getX(), y = e.getY();
            switch (e.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    touching = true;
                    moveTo(x, y, now, false);
                    spawnRipple(x, y, true);
                    lastDownMs = now;
                    break;
                case MotionEvent.ACTION_MOVE:
                    moveTo(x, y, now, true);
                    break;
                case MotionEvent.ACTION_UP:
                case MotionEvent.ACTION_CANCEL:
                    touching = false;
                    break;
                default:
                    break;
            }
        }

        @Override
        public Bundle onCommand(String action, int x, int y, int z, Bundle extras, boolean resultRequested) {
            // Many launchers send taps on empty home-screen space as a command instead of raw touches.
            if (ready && WallpaperManager.COMMAND_TAP.equals(action)) {
                long now = SystemClock.uptimeMillis();
                if (now - lastDownMs > 400) {
                    moveTo(x, y, now, false);
                    spawnRipple(x, y, true);
                }
            }
            return super.onCommand(action, x, y, z, extras, resultRequested);
        }

        private void moveTo(float x, float y, long now, boolean rippleBySpeed) {
            float dtm = Math.max(1f, now - lastMoveMs);
            float sp = px < -1000 ? 0 : (float) Math.hypot(x - px, y - py) / dtm * 1000f;
            pSpeed = Math.max(pSpeed * 0.6f, Math.min(sp, 4000f * dens));
            px = x;
            py = y;
            lastMoveMs = now;
            if (rippleBySpeed && sp > 140f * dens && now - lastRippleMs > 140) {
                spawnRipple(x, y, false);
                lastRippleMs = now;
            }
        }

        private void spawnRipple(float x, float y, boolean big) {
            float REF = P.REF;
            float[] r = new float[10];
            r[0] = (x - camTx) / camS;
            r[1] = (y - camTy) / camS;
            r[2] = (float) t;
            r[3] = (big ? 0.6f : 0.45f) * REF;
            r[4] = (big ? 0.045f : 0.03f) * REF;
            r[5] = (big ? 0.02f : 0.008f) * REF;
            r[6] = big ? 0.4f : 0.18f;
            r[7] = big ? 1.6f : 1.0f;
            ripples.add(r);
            if (ripples.size() > 8) ripples.remove(0);
        }

        // ───────────── layout & glyph atlas ─────────────
        private void layout() {
            if (!ready || sw <= 0 || sh <= 0) return;
            s0 = Math.min(sw * 0.96f / P.W, sh * 0.9f / P.H);
            s1 = s0 * ZOOM;
            buildAtlas(CW * s1 * 1.03f, CH * s1 * 1.03f);
            float r = (float) Math.hypot(sw, sh) * 0.62f;
            float inner = Math.min(sw, sh) * 0.35f / r;
            vigPaint.setShader(new RadialGradient(sw / 2f, sh * 0.45f, r,
                    new int[]{0x00000000, 0x00000000, 0x99000000},
                    new float[]{0f, Math.min(0.9f, inner), 1f}, Shader.TileMode.CLAMP));
        }

        private void buildAtlas(float cw, float ch) {
            atw = Math.max(2, Math.round(cw));
            ath = Math.max(3, Math.round(ch));
            int ng = P.glyphs.length();
            if (atlas != null) atlas.recycle();
            atlas = Bitmap.createBitmap(atw * ng, ath * BUCKETS, Bitmap.Config.ARGB_8888);
            Canvas c = new Canvas(atlas);
            Paint tp = new Paint(Paint.ANTI_ALIAS_FLAG);
            tp.setTypeface(Typeface.create(Typeface.MONOSPACE, Typeface.NORMAL));
            tp.setTextAlign(Paint.Align.CENTER);
            float fs = ath * 0.98f;
            tp.setTextSize(fs);
            float mw = tp.measureText("M");
            if (mw > atw * 1.04f) {
                fs *= atw * 1.04f / mw;
                tp.setTextSize(fs);
            }
            Paint.FontMetrics fm = tp.getFontMetrics();
            float baseOff = -(fm.ascent + fm.descent) / 2f;
            for (int b = 0; b < BUCKETS; b++) {
                tp.setColor(themeColor(b / (float) (BUCKETS - 1)));
                for (int k = 1; k < ng; k++) {
                    c.drawText(String.valueOf(P.glyphs.charAt(k)), k * atw + atw / 2f, b * ath + ath * 0.5f + baseOff, tp);
                }
            }
        }

        private int themeColor(float tt) {
            float g = 26f + 229f * (float) Math.pow(tt, 0.92), k = tt * tt;
            int r = (int) (g * (1 - 0.10f * k));
            int gg = (int) (g * (1 - 0.04f * k));
            int bb = (int) Math.min(255f, g * (1 + 0.03f * k));
            return Color.rgb(r, gg, bb);
        }

        // ───────────── frame loop ─────────────
        private void drawFrame() {
            handler.removeCallbacks(frameRunner);
            if (!ready || atlas == null) return;
            long nowNs = System.nanoTime();
            float dt = Math.min(1f / 30f, Math.max(0f, (nowNs - lastNs) / 1e9f));
            lastNs = nowNs;
            t = 13.0 + (SystemClock.elapsedRealtime() - startMs) / 1000.0;

            SurfaceHolder holder = getSurfaceHolder();
            Canvas c = null;
            try {
                if (hardwareCanvas) {
                    try {
                        c = holder.lockHardwareCanvas();
                    } catch (Exception e) {
                        hardwareCanvas = false;
                    }
                }
                if (c == null && !hardwareCanvas) c = holder.lockCanvas();
                if (c != null) render(c, dt);
            } catch (Exception e) {
                Log.e(TAG, "draw failed", e);
            } finally {
                if (c != null) {
                    try {
                        holder.unlockCanvasAndPost(c);
                    } catch (Exception ignored) {
                    }
                }
            }
            if (visible) handler.postDelayed(frameRunner, FRAME_MS);
        }

        private void render(Canvas c, float dt) {
            final PortraitData P = this.P;
            final float W = P.W, H = P.H, REF = P.REF;
            final int n = P.n;

            // camera: zoomed-in portrait with a slow drift
            final float s = (float) (s1 * (1 + 0.022 * Math.sin(t * 0.21)));
            final float tx = (float) (sw / 2f - P.focusX * s + 4.5 * dens * Math.sin(t * 0.17));
            final float ty = (float) (sh * FOCUS_Y - P.focusY * s + 3.0 * dens * Math.sin(t * 0.23 + 1.1));
            camS = s;
            camTx = tx;
            camTy = ty;

            // pointer
            long nowMs = SystemClock.uptimeMillis();
            float pTarget = (touching || nowMs - lastMoveMs < 600) ? 1f : 0f;
            pActive += (pTarget - pActive) * Math.min(1f, dt * 6f);
            pSpeed *= (float) Math.exp(-dt * 4f);
            final float pf = pActive * (0.55f + 0.45f * Math.min(1f, pSpeed / (700f * dens)));
            final float pwx = (px - tx) / s, pwy = (py - ty) / s;
            final float PR = 0.13f * REF, PR2 = PR * PR, FORCE = 28f * 0.03f * REF;

            // eyes: follow the finger, otherwise glance around; random blinks
            if (pActive > 0.3f) {
                float esx = P.ex * s + tx, esy = P.ey * s + ty;
                gtx = (float) (2 / Math.PI * Math.atan((px - esx) / (sw * 0.22f)) * 0.38);
                gty = (float) (2 / Math.PI * Math.atan((py - esy) / (sh * 0.22f)) * 0.22);
                nextSacc = t + 1.5;
            } else if (t > nextSacc) {
                if (rnd.nextFloat() < 0.4f) {
                    gtx = 0;
                    gty = 0;
                } else {
                    gtx = (rnd.nextFloat() * 2 - 1) * 0.22f;
                    gty = (rnd.nextFloat() * 2 - 1) * 0.1f;
                }
                nextSacc = t + 1.2 + rnd.nextFloat() * 2.3;
            }
            float kk = (float) (1 - Math.exp(-dt * 16));
            gx += (gtx - gx) * kk;
            gy += (gty - gy) * kk;
            if (blinkAt < 0 && t >= nextBlink) {
                blinkAt = t;
                dbl = rnd.nextFloat() < 0.17f;
                dbld = false;
            }
            if (blinkAt >= 0) {
                double bt = t - blinkAt;
                final double C1 = 0.085, H1 = 0.05, O1 = 0.16;
                if (bt < 0) lid = 0;
                else if (bt < C1) lid = smoother((float) (bt / C1));
                else if (bt < C1 + H1) lid = 1;
                else if (bt < C1 + H1 + O1) lid = 1 - smoother((float) ((bt - C1 - H1) / O1));
                else {
                    lid = 0;
                    if (dbl && !dbld) {
                        dbld = true;
                        blinkAt = t + 0.07;
                    } else {
                        blinkAt = -1;
                        nextBlink = t + 2.7 + rnd.nextFloat() * 3.7;
                    }
                }
            }
            final float up = -1.15f + 1.5f * lid, lo = 1.15f - 0.8f * lid;
            final float gsx = gx * P.eSW * 0.9f, gsy = gy * P.eSH * 0.9f;

            // ripples
            for (int j = ripples.size() - 1; j >= 0; j--) {
                float[] r = ripples.get(j);
                float age = (float) (t - r[2]);
                if (age > r[7] || age < 0) {
                    ripples.remove(j);
                    continue;
                }
                r[8] = r[3] * age;
                float f = 1 - age / r[7];
                r[9] = f * f;
            }
            final int nr = ripples.size();

            // breathing and hair
            final float sB = (float) Math.sin(t * 1.15);
            final float breathFace = -sB * 0.0028f * H, breathBody = -sB * 0.0045f * H;
            final float swayFace = (float) Math.sin(t * 0.575 + 0.4) * 0.0018f * W, expand = sB * 0.006f;
            final float gust = (float) (0.75 + 0.25 * Math.sin(t * 0.37) + 0.15 * Math.sin(t * 0.83 + 1.3));
            final float hairAmp = 0.010f * REF * (P.longHair ? 1f : 0.5f) * gust;
            final float K = 28f, DAMP = 7.8f;

            c.drawColor(Color.BLACK);
            final float cw = CW * s, ch = CH * s, hcw = cw / 2f, hch = ch / 2f;
            final int[] lut = P.lut;

            for (int i = 0; i < n; i++) {
                final int reg = P.reg[i];
                final float hx = P.hx[i], hy = P.hy[i];
                float ox = 0, oy = 0, bl = 0, L = P.lum[i];
                int gs = 0;

                final float bwi = P.bw[i];
                oy += breathFace * (1 - bwi) + breathBody * bwi;
                ox += swayFace * (1 - bwi) + (hx - W / 2f) * expand * bwi;

                if (reg == 1) {
                    final float xn = P.lxn[i], yn = P.lyn[i], zn = P.zone[i];
                    float wave = (float) (0.62 * Math.sin(yn * 3.2 - t * 1.9 + zn)
                            + 0.38 * Math.sin(yn * 1.4 + xn * 1.1 - t * 1.15 + zn * 0.6));
                    float a = P.hw[i] * hairAmp;
                    float along = a * wave, perp = (float) (a * 0.22 * Math.sin(xn * 2.3 - t * 1.4 + zn));
                    ox += along * P.ca - perp * P.sa;
                    oy += along * P.sa + perp * P.ca;
                    bl += 0.12f * P.hw[i] * Math.max(0f, wave);
                    if (wave > 0.55f) gs = 1;
                } else if (reg == 3 || reg == 4) {
                    float w = P.eyeW[i];
                    if (w > 0 && (gsx != 0 || gsy != 0)) {
                        float sx = gsx * w, sy = gsy * w;
                        L += P.sampleTex(hx - (sx * P.ca - sy * P.sa), hy - (sx * P.sa + sy * P.ca)) - P.eyeBase[i];
                    }
                    float ev = P.ev[i];
                    if (ev < up || ev > lo) L = P.skin[reg - 3] * (0.93f + 0.07f * P.ph[i]);
                    else if (lid > 0.06f && ev < up + 0.3f) L *= 0.45f;
                    bl += (float) (0.04 * Math.sin(t * 2.3 + P.ph[i] * 6));
                }

                for (int j = 0; j < nr; j++) {
                    float[] r = ripples.get(j);
                    float ddx = hx - r[0], ddy = hy - r[1];
                    float d = (float) Math.sqrt(ddx * ddx + ddy * ddy) + 1e-3f;
                    float q = (d - r[8]) / r[4];
                    if (q > 3 || q < -3) continue;
                    float band = (float) Math.exp(-q * q) * r[9];
                    ox += ddx / d * r[5] * band;
                    oy += ddy / d * r[5] * band;
                    bl += r[6] * band;
                }

                // spring-damper push away from the finger
                float fxp = 0, fyp = 0;
                if (pf > 0.001f) {
                    float ddx = hx - pwx, ddy = hy - pwy, d2 = ddx * ddx + ddy * ddy;
                    if (d2 < PR2) {
                        float d = (float) Math.sqrt(d2) + 1e-3f, f = 1 - d / PR;
                        float ff = f * f * FORCE * RESP[reg] * pf, nx = ddx / d, ny = ddy / d;
                        fxp = ff * (nx - ny * 0.3f);
                        fyp = ff * (ny + nx * 0.3f);
                    }
                }
                float vx = vxA[i], vy = vyA[i], dx = dxA[i], dy = dyA[i];
                if (fxp != 0 || fyp != 0 || dx != 0 || dy != 0 || vx != 0 || vy != 0) {
                    vx += (fxp - K * dx - DAMP * vx) * dt;
                    vy += (fyp - K * dy - DAMP * vy) * dt;
                    dx += vx * dt;
                    dy += vy * dt;
                    float md = MAXD[reg] * REF, m2 = dx * dx + dy * dy;
                    if (m2 > md * md) {
                        float sc = md / (float) Math.sqrt(m2);
                        dx *= sc;
                        dy *= sc;
                        vx *= 0.7f;
                        vy *= 0.7f;
                    }
                    if (Math.abs(dx) < 1e-3f && Math.abs(dy) < 1e-3f && Math.abs(vx) < 1e-3f && Math.abs(vy) < 1e-3f) {
                        dx = dy = vx = vy = 0;
                    }
                    vxA[i] = vx;
                    vyA[i] = vy;
                    dxA[i] = dx;
                    dyA[i] = dy;
                    bl += Math.min(0.22f, (float) Math.sqrt(m2) / md * 0.2f);
                }

                final float x = (hx + ox + dx) * s + tx, y = (hy + oy + dy) * s + ty;
                if (x < -cw || x > sw + cw || y < -ch || y > sh + ch) continue;
                float Lf = L + bl;
                if (Lf < 0) Lf = 0;
                else if (Lf > 1) Lf = 1;
                int k = Math.min(LUT_N - 1, (int) (Lf * (LUT_N - 1)) + gs * 3);
                int gi = lut[k];
                if (gi == 0) continue;
                int b = Math.round(Lf * (BUCKETS - 1));
                if (b < 1) b = 1;
                drawGlyph(c, gi, b, x - hcw, y - hch, cw, ch);
            }

            // stray hair strands drifting off the silhouette
            for (int j = 0; j < P.sI.length; j++) {
                int i = P.sI[j];
                float per = P.sPer[j];
                float f = (float) (((t + P.sPh[j]) % per) / per);
                float e = (float) Math.sin(Math.PI * f), amp = P.sAmp[j] * e * e;
                float wig = (float) Math.sin(t * 1.3 + P.sPh[j]) * amp * 0.3f;
                float x = (P.hx[i] + P.sNx[j] * amp - P.sNy[j] * wig + dxA[i]) * s + tx;
                float y = (P.hy[i] + P.sNy[j] * amp + P.sNx[j] * wig + dyA[i] + breathFace) * s + ty;
                float Lf = (0.3f + 0.5f * P.lum[i]) * e;
                if (Lf < 0.06f) continue;
                int b = Math.max(1, Math.min(BUCKETS - 1, Math.round(Lf * (BUCKETS - 1))));
                drawGlyph(c, P.sG[j], b, x - hcw, y - hch, cw, ch);
            }

            c.drawRect(0, 0, sw, sh, vigPaint);
        }

        private void drawGlyph(Canvas c, int gi, int b, float left, float top, float w, float h) {
            src.set(gi * atw, b * ath, gi * atw + atw, b * ath + ath);
            dst.set(left, top, left + w, top + h);
            c.drawBitmap(atlas, src, dst, bmpPaint);
        }

        private float smoother(float x) {
            if (x < 0) x = 0;
            else if (x > 1) x = 1;
            return x * x * x * (x * (x * 6 - 15) + 10);
        }
    }
}
