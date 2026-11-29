package io.github.mrityunjaytiwari.asciiportrait;

import android.content.res.AssetManager;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/** Pre-analysed portrait (exported from the web version's in-browser image analysis). */
final class PortraitData {
    int n;
    float W, H, REF, floor;
    int TW, TH;
    float ed, ca, sa, eSW, eSH, ex, ey, focusX, focusY;
    final float[] skin = new float[2];
    boolean longHair;
    String glyphs;
    int[] lut;

    float[] hx, hy, lum, ev, eyeW, eyeBase, hw, lxn, lyn, zone, bw, ph;
    byte[] reg;
    float[] eyeTex;

    int[] sI, sG;
    float[] sNx, sNy, sAmp, sPer, sPh;

    static PortraitData load(AssetManager am) throws Exception {
        JSONObject o = new JSONObject(readAll(am.open("portrait.json")));
        PortraitData d = new PortraitData();
        d.n = o.getInt("n");
        d.W = (float) o.getDouble("W");
        d.H = (float) o.getDouble("H");
        d.REF = (float) o.getDouble("REF");
        d.TW = o.getInt("TW");
        d.TH = o.getInt("TH");
        d.floor = (float) o.getDouble("floor");
        d.focusX = (float) o.getDouble("focusX");
        d.focusY = (float) o.getDouble("focusY");
        d.longHair = o.optBoolean("longHair", true);

        JSONObject g = o.getJSONObject("geo");
        d.ed = (float) g.getDouble("ed");
        d.ca = (float) g.getDouble("ca");
        d.sa = (float) g.getDouble("sa");
        d.eSW = (float) g.getDouble("eSW");
        d.eSH = (float) g.getDouble("eSH");
        d.ex = (float) g.getDouble("ex");
        d.ey = (float) g.getDouble("ey");

        JSONArray sk = o.getJSONArray("skin");
        d.skin[0] = (float) sk.getDouble(0);
        d.skin[1] = (float) sk.getDouble(1);

        d.glyphs = o.getString("glyphs");
        JSONArray lut = o.getJSONArray("lut");
        d.lut = new int[lut.length()];
        for (int i = 0; i < d.lut.length; i++) d.lut[i] = lut.getInt(i);

        JSONObject a = o.getJSONObject("arrays");
        d.hx = f32(a.getString("hx"));
        d.hy = f32(a.getString("hy"));
        d.lum = f32(a.getString("lum"));
        d.ev = f32(a.getString("ev"));
        d.eyeW = f32(a.getString("eyeW"));
        d.eyeBase = f32(a.getString("eyeBase"));
        d.hw = f32(a.getString("hw"));
        d.lxn = f32(a.getString("lxn"));
        d.lyn = f32(a.getString("lyn"));
        d.zone = f32(a.getString("zone"));
        d.bw = f32(a.getString("bw"));
        d.ph = f32(a.getString("ph"));
        d.reg = Base64.decode(a.getString("reg"), Base64.DEFAULT);

        byte[] et = Base64.decode(o.getString("eyeTex"), Base64.DEFAULT);
        d.eyeTex = new float[et.length];
        for (int i = 0; i < et.length; i++) d.eyeTex[i] = (et[i] & 0xff) / 255f;

        JSONArray st = o.getJSONArray("stray");
        int m = st.length();
        d.sI = new int[m]; d.sG = new int[m];
        d.sNx = new float[m]; d.sNy = new float[m]; d.sAmp = new float[m]; d.sPer = new float[m]; d.sPh = new float[m];
        for (int j = 0; j < m; j++) {
            JSONArray s = st.getJSONArray(j);
            d.sI[j] = s.getInt(0);
            d.sNx[j] = (float) s.getDouble(1);
            d.sNy[j] = (float) s.getDouble(2);
            d.sAmp[j] = (float) s.getDouble(3);
            d.sPer[j] = (float) s.getDouble(4);
            d.sPh[j] = (float) s.getDouble(5);
            d.sG[j] = s.getInt(6);
        }
        return d;
    }

    /** Bilinear sample of the blurred tone texture at a world position (used for eye gaze). */
    float sampleTex(float x, float y) {
        float fx = clamp(x / W * TW - 0.5f, 0, TW - 1.001f);
        float fy = clamp(y / H * TH - 0.5f, 0, TH - 1.001f);
        int x0 = (int) fx, y0 = (int) fy;
        float tx = fx - x0, ty = fy - y0;
        int i = y0 * TW + x0;
        float v = (eyeTex[i] * (1 - tx) + eyeTex[i + 1] * tx) * (1 - ty)
                + (eyeTex[i + TW] * (1 - tx) + eyeTex[i + TW + 1] * tx) * ty;
        return floor + (1 - floor) * v;
    }

    static float clamp(float v, float a, float b) {
        return v < a ? a : (v > b ? b : v);
    }

    private static float[] f32(String b64) {
        byte[] b = Base64.decode(b64, Base64.DEFAULT);
        float[] out = new float[b.length / 4];
        ByteBuffer.wrap(b).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer().get(out);
        return out;
    }

    private static String readAll(InputStream in) throws IOException {
        try (InputStream is = in; ByteArrayOutputStream bo = new ByteArrayOutputStream()) {
            byte[] buf = new byte[16384];
            int r;
            while ((r = is.read(buf)) > 0) bo.write(buf, 0, r);
            return bo.toString("UTF-8");
        }
    }
}
