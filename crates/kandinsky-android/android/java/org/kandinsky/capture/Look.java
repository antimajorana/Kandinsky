package org.kandinsky.capture;

import org.json.JSONObject;

import android.content.Context;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

/** The desktop box's look (crates/kandinsky-capture/src/look.rs, from ui/src/styles/tokens.css): its palette, picked by the phone's night mode, and its shapes. */
public final class Look {
    public final boolean dark;
    /** An e-ink screen (a Boox): black on white, no ripple or elevation — each change is a panel refresh. */
    public final boolean eink;
    public final int bg, app, paper, pop, hover, border, borderStrong, text, titleColor, muted, faint, accent, accentSoft, purple, green, red, accentFg;
    public final float density;

    /** A file as the app names it, as on the desktop (ui/src/lib/paths.ts `shownName`): a text note without its extension
     *  (`hubbard`), every other file — a PDF, a picture, a drawing — with it. Paths copied, linked
     *  or sent keep the real name. */
    static String shownName(String path) {
        String b = path.replaceAll("/+$", "");
        b = b.substring(b.lastIndexOf('/') + 1);
        return b.matches("(?i).+\\.(md|markdown|txt|page)") && !b.matches("(?i).+\\.excalidraw\\.md") ? b.replaceFirst("(?i)\\.(md|markdown|txt|page)$", "") : b;
    }

    /** The page's tokens each of Look's colours is read from (null: kept as the app's own), in the constructor's order. */
    private static final String[] TOKENS = { "--bg-elev", "--bg-app", "--bg-elev", "--bg-hover", "--border", "--border-strong", "--text", "--text-muted", "--text-faint", "--accent", "--accent-soft", null, null, null, "--accent-fg" };
    private static final String PREFS = "kandinsky.look", KEY = "page";

    static boolean systemDark(Context c) { return (c.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES; }

    /** The page's look as last saved, or null: none yet, or it follows the phone and the phone has since turned dark or
     *  light (the page sends the new one as it loads). */
    private static JSONObject saved(Context c, boolean systemDark) {
        try {
            String s = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null);
            if (s == null) return null;
            JSONObject o = new JSONObject(s);
            return o.optBoolean("system", false) && o.optBoolean("dark") != systemDark ? null : o;
        } catch (Exception e) { return null; }
    }

    /** The page's look (lib/settings.svelte.ts: {dark, system, "--bg": …}) kept for every native screen made after;
     *  true when it differs from the one kept (the screens on show are then drawn again). */
    static boolean save(Context c, String json) {
        android.content.SharedPreferences p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (json == null || json.equals(p.getString(KEY, null))) return false;
        try { new JSONObject(json); } catch (Exception e) { return false; }
        p.edit().putString(KEY, json).apply();
        return true;
    }

    /** Whether the last Look made was e-ink: what `Host.einkScreen` answers, where there is no Context to ask. */
    static volatile boolean einkApp = isEink();

    Look(Context c) {
        eink = Edition.of(c) == Edition.BOOX || isEink(); // the Boox app is always e-ink
        einkApp = eink;
        boolean dark = !eink && systemDark(c);
        // e-ink: everything a little larger, its text too (label)
        density = c.getResources().getDisplayMetrics().density * (eink ? EINK_SCALE : 1f);
        // the vault's own look, as its page last drew it (the theme the phone chose, its palette, its accent): every
        // native screen takes the page's colours, so the app's bars, Settings, sheets and readers match the page
        JSONObject page = eink ? null : saved(c, dark);
        if (page != null) dark = page.optBoolean("dark", dark);
        this.dark = dark;
        int[] you = eink || page != null ? null : wallpaper(c, dark); // Android 12+: the accent is the wallpaper's (Material You)
        int[] t; // bg, app, pop, hover, border, borderStrong, text, muted, faint, accent, accentSoft, purple, green, red, accentFg
        if (dark) {
            int a = you != null ? you[0] : 0xff92daba;
            t = new int[] { 0xff26332e, 0xff131c19, 0xff26332e, 0x0bffffff, 0x1affffff, 0x30ffffff, 0xffe0e9e3, 0xffadbbb3, 0xff96a79e, a, a & 0xffffff | 0x26000000, 0xffc4a7ff, 0xff86d1a0, 0xfff28b8f, 0xff132d23 };
        } else if (eink) {
            t = new int[] { 0xffffffff, 0xffffffff, 0xffffffff, 0x00000000, 0xff8a8a8a, 0xff000000, 0xff000000, 0xff1f1f1f, 0xff3a3a3a, 0xff000000, 0xffe4e4e4, 0xff000000, 0xff145c2e, 0xff8f1a20, 0xffffffff };
        } else {
            int a = you != null ? you[0] : 0xff23684f;
            t = new int[] { 0xfffffefa, 0xfff1f3ed, 0xfffffefa, 0x0b20352e, 0x1a20352e, 0x3320352e, 0xff2d3631, 0xff58665f, 0xff68736c, a, a & 0xffffff | 0x1a000000, 0xff8150d6, 0xff2f9e5c, 0xffd4464f, 0xffffffff };
        }
        if (page != null) for (int i = 0; i < TOKENS.length; i++) if (TOKENS[i] != null) t[i] = cssColor(page.optString(TOKENS[i], null), t[i]);
        bg = t[0]; app = t[1]; pop = t[2]; hover = t[3]; border = t[4]; borderStrong = t[5]; text = t[6]; muted = t[7]; faint = t[8];
        accent = t[9]; accentSoft = t[10]; purple = t[11]; green = t[12]; red = t[13]; accentFg = t[14];
        paper = page != null ? parseCss(page.optString("--bg"), bg) : eink ? bg : dark ? 0xff18221f : 0xfffdfcf9;
        titleColor = page != null ? parseCss(page.optString("--heading"), text) : eink ? text : dark ? 0xffeff5ef : 0xff20352e;
    }

    // faint and the light accent are a step darker (lighter in dark) than the desktop's tokens: on a phone they carry
    // small text (a row's detail, a section's name), which Android's quality bar wants at 4.5:1 on every surface here
    // (the desktop's faint was 3.5–4.3:1). Measured on the devices; docs/design/DESIGN-android.md.
    static final float EINK_SCALE = 1.12f;

    public int dp(float v) { return Math.round(v * density); }

    /** A menu card in `pop` shown by `anchor` — above it (the bottom bar's menus) or under it — its middle over the
     *  anchor and always whole on the screen: inside the window's visible part, clear of the system bars, 8 dp from the
     *  edges. Measured at the popup's own width (measured unbounded, its rows did not wrap and its height was wrong),
     *  placed at a position of the screen (a dropdown's offsets are shifted by the platform when the menu would not fit). */
    void showBy(android.widget.PopupWindow pop, View card, View anchor, boolean above) {
        int m = dp(8);
        android.graphics.Rect frame = new android.graphics.Rect();
        anchor.getWindowVisibleDisplayFrame(frame);
        int w = Math.min(pop.getWidth(), Math.max(1, frame.width() - 2 * m));
        pop.setWidth(w);
        int maxHeight = Math.max(1, frame.height() - 2 * m);
        card.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(maxHeight, View.MeasureSpec.AT_MOST));
        int h = card.getMeasuredHeight();
        if (h >= maxHeight) pop.setHeight(h); // a menu as tall as the screen: no taller
        int[] at = new int[2];
        anchor.getLocationOnScreen(at);
        int x = Math.max(frame.left + m, Math.min(at[0] + (anchor.getWidth() - w) / 2, frame.right - w - m));
        int y = above ? at[1] - h - m : at[1] + anchor.getHeight() + m;
        y = Math.max(frame.top + m, Math.min(y, frame.bottom - h - m));
        pop.showAtLocation(anchor, Gravity.TOP | Gravity.LEFT, x, y);
    }

    /** Boox tablets: Onyx's framework carries its e-ink refresh API (`android.onyx.ViewUpdateHelper`, which Onyx's own
     *  SDK finds the same way — boox_5c_re docs/ONYX-EPD-PEN.md); else the maker or brand says Onyx. */
    static boolean isEink() {
        try { Class.forName("android.onyx.ViewUpdateHelper"); return true; } catch (ClassNotFoundException | LinkageError e) { /* not a Boox framework */ }
        String m = (android.os.Build.MANUFACTURER + " " + android.os.Build.BRAND).toLowerCase(java.util.Locale.ROOT);
        return m.contains("onyx") || m.contains("boox");
    }

    /** One full (GC16) refresh of the screen, the way Onyx's framework clears ghosts after a scroll: the next update made
     *  a full one, then everything repainted (boox_5c_re ONYX-EPD-PEN.md); else the view's own refresh, full mode 98.
     *  Nothing on other devices. */
    /** A refresh that clears most ghosts without the black-and-white flash: Onyx's REGAL waveform (UI_REGAL_MODE 6,
     *  boox_5c_re ONYX-EPD-PEN.md) — what the app does by itself; the flashing one (fullRefresh) only when asked. The
     *  user: "the app does a full refresh too often and it's strident". */
    static void calmRefresh(android.view.View v) {
        try { android.view.View.class.getMethod("refreshScreen", int.class).invoke(v, 6); }
        catch (ReflectiveOperationException | LinkageError e) { v.invalidate(); } // not Onyx: a plain redraw
    }

    static void fullRefresh(android.view.View v) {
        try {
            Class<?> h = Class.forName("android.onyx.ViewUpdateHelper");
            h.getMethod("applyGCOnce").invoke(null);
            for (String name : new String[] { "repaintEverything", "repaintEveryThing" }) {
                try { h.getMethod(name).invoke(null); v.invalidate(); return; } catch (NoSuchMethodException e) { /* the other spelling */ }
            }
            v.invalidate();
            return;
        } catch (ReflectiveOperationException | LinkageError e) { /* not Onyx's framework, or another version */ }
        try { android.view.View.class.getMethod("refreshScreen", int.class).invoke(v, 98); } catch (ReflectiveOperationException | LinkageError e) { /* not e-ink */ }
    }

    /** Onyx's WebView injects its own e-ink CSS (`!important` colours from the per-app settings) into network pages, and
     *  Kandinsky's page is one (127.0.0.1): off, so Kandinsky's own e-ink look is the one shown. Nothing on other devices. */
    static void noInjectedCss(android.webkit.WebView w) {
        try { android.webkit.WebView.class.getMethod("setCssInjectEnabled", boolean.class).invoke(w, false); } catch (ReflectiveOperationException | LinkageError e) { /* not Onyx's WebView */ }
    }

    /** A view's elevation: none on e-ink (a shadow is dither there; the border marks the edge). */
    public float elevation(float v) { return eink ? 0 : dp(v); }

    /** A rounded shape: fill, corner radius (dp), a hairline border (0 = none). */
    public GradientDrawable round(int fill, float radius, int stroke) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(fill);
        g.setCornerRadius(dp(radius));
        if (stroke != 0) g.setStroke(eink ? dp(1.5f) : Math.max(1, (int) density), stroke); // e-ink: lines that read on the panel
        return g;
    }

    /** The shape, with the platform's touch ripple in the box's hover colour. */
    public Drawable pressable(int fill, float radius, int stroke) {
        if (eink) return round(fill, radius, stroke); // a ripple animates: ghosting on e-ink
        int ripple = dark ? 0x33ffffff : 0x220f172a;
        return new RippleDrawable(ColorStateList.valueOf(ripple), round(fill, radius, stroke), round(0xffffffff, radius, 0));
    }

    /** A 40 dp look on a 48 dp touch target: the view is 48 dp tall, its background inset 4 dp above and below. */
    public Drawable target(Drawable look) { return target(look, 40); }

    /** A look `drawn` dp tall on a 48 dp touch target (Material's chips: 32 in 48). */
    public Drawable target(Drawable look, float drawn) {
        int inset = dp((48 - drawn) / 2);
        return new android.graphics.drawable.InsetDrawable(look, 0, inset, 0, inset);
    }

    public TextView label(Context c, String s, float sp, int color) {
        TextView t = new TextView(c);
        t.setText(s);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, eink ? sp * EINK_SCALE : sp);
        t.setTextColor(color);
        t.setGravity(Gravity.CENTER_VERTICAL);
        return t;
    }

    static final Typeface MEDIUM = Typeface.create("sans-serif-medium", Typeface.NORMAL);

    /** Display titles use the platform's serif for script coverage. E-ink keeps the heavier sans face. */
    public TextView title(Context c, String s, float sp) {
        TextView t = label(c, s, sp, titleColor);
        t.setTypeface(eink ? MEDIUM : Typeface.SERIF);
        if (android.os.Build.VERSION.SDK_INT >= 28) t.setAccessibilityHeading(true);
        return t;
    }

    /** The tap area stays 48 dp even when the icon itself is small. */
    public ImageView iconButton(Context c, String name, String description, View.OnClickListener tap) {
        ImageView i = new ImageView(c);
        i.setImageDrawable(icon(c, name, text));
        i.setScaleType(ImageView.ScaleType.CENTER);
        i.setBackground(pressable(0, 12, 0));
        i.setContentDescription(description);
        i.setTooltipText(description);
        i.setLayoutParams(new LinearLayout.LayoutParams(dp(48), dp(48)));
        i.setOnClickListener(tap);
        return i;
    }

    /** The app's illustrated launcher mark, with the monochrome mark on e-ink. */
    View vaultMark(Context c, int size) {
        if (eink) return brand(c, size);
        ImageView mark = new ImageView(c);
        mark.setImageDrawable(c.getApplicationInfo().loadIcon(c.getPackageManager()));
        mark.setScaleType(ImageView.ScaleType.FIT_CENTER);
        return mark;
    }

    /** One of the box's icons (res/drawable/ic_<name>.xml, generated from the desktop's paths), tinted. */
    public Drawable icon(Context c, String name, int color) {
        int id = c.getResources().getIdentifier("ic_" + name, "drawable", c.getPackageName());
        if (id == 0) { // a name with no icon (phone.rs `every_icon_the_java_asks_for_is_drawn`): blank, never a crash
            android.util.Log.w("KandinskyLook", "no icon " + name);
            return new android.graphics.drawable.ColorDrawable(0);
        }
        Drawable d = c.getDrawable(id).mutate();
        d.setTint(color);
        return d;
    }

    /** The widest a column of text runs: ~70 characters of 15 sp body text (DESIGN-android.md, line length). */
    public static final int READABLE_DP = 600;

    /** `content` at most READABLE_DP wide, centred: on a tablet a settings page does not stretch edge to edge; on a
     *  phone it is as wide as the screen. */
    public View readable(Context c, View content) {
        int cap = dp(READABLE_DP);
        FrameLayout f = new FrameLayout(c) {
            @Override protected void onMeasure(int ws, int hs) {
                FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) content.getLayoutParams();
                lp.width = MeasureSpec.getSize(ws) > cap ? cap : ViewGroup.LayoutParams.MATCH_PARENT;
                super.onMeasure(ws, hs);
            }
        };
        f.addView(content, new FrameLayout.LayoutParams(-1, -2, Gravity.CENTER_HORIZONTAL));
        return f;
    }

    /** The brand tile: a rounded square, accent to purple, an "A" (look.rs `brand`). */
    TextView brand(Context c, float size) {
        TextView t = label(c, "A", size * 0.55f, accentFg);
        t.setGravity(Gravity.CENTER);
        t.setTypeface(Typeface.DEFAULT_BOLD);
        GradientDrawable g = new GradientDrawable(GradientDrawable.Orientation.TL_BR, new int[] {accent, purple});
        g.setCornerRadius(dp(size * 0.28f));
        t.setBackground(g);
        return t;
    }

    /** A short form as the desktop shows it: monospace, on a soft chip. */
    TextView code(Context c, String s) {
        TextView t = label(c, s, 12.5f, text);
        t.setTypeface(Typeface.MONOSPACE);
        t.setPadding(dp(6), dp(2), dp(6), dp(2));
        t.setBackground(pressable(hover, 5, border));
        return t;
    }

    /** A list row as the desktop draws it — icon, label, the detail quiet at the right (under the label when both do not
     *  fit: Row) — at least 48 dp for a finger. */
    public Row row(Context c, String icon, String label, String detail) {
        ImageView i = null;
        LinearLayout.LayoutParams at = null;
        if (icon != null) {
            i = new ImageView(c);
            i.setImageDrawable(icon(c, icon, muted));
            at = new LinearLayout.LayoutParams(dp(19), dp(19));
            at.setMarginEnd(dp(14));
        }
        TextView t = label(c, label, 15.5f, text);
        t.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
        TextView d = null;
        if (detail != null && !detail.isEmpty()) {
            d = label(c, detail, 12.5f, faint);
            d.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
        }
        Row r = new Row(c, i, at, t, d, dp(10));
        r.setGravity(Gravity.CENTER_VERTICAL);
        r.setMinimumHeight(dp(48));
        r.setPadding(dp(12), dp(6), dp(12), dp(6));
        r.setBackground(pressable(0x00000000, 8, 0));
        return r;
    }

    /** A button: the accent filled (the one thing to do on a screen), else outlined. */
    public TextView button(Context c, String s, boolean primary) {
        TextView b = label(c, s, 15, primary ? accentFg : text);
        if (primary) b.setTypeface(MEDIUM);
        b.setGravity(Gravity.CENTER);
        b.setMinHeight(dp(48)); // Material's 40 dp button in a 48 dp touch target
        b.setBackground(target(pressable(primary ? accent : 0x00000000, 10, primary ? 0 : borderStrong)));
        b.setPadding(dp(18), 0, dp(18), 0);
        return b;
    }

    /** A section's name over its rows: small, quiet, a little spaced. */
    public TextView heading(Context c, String s) {
        TextView h = label(c, s.toUpperCase(java.util.Locale.ROOT), 11.5f, faint);
        h.setLetterSpacing(0.08f);
        h.setPadding(dp(16), dp(22), dp(16), dp(6));
        return h;
    }

    /** A card holding rows: the box's surface, rounded, a hairline. */
    public LinearLayout card(Context c) {
        LinearLayout k = new LinearLayout(c);
        k.setOrientation(LinearLayout.VERTICAL);
        k.setPadding(dp(4), dp(4), dp(4), dp(4));
        k.setBackground(round(bg, 14, border));
        return k;
    }

    /** A CSS colour as the page computes it (`rgb(r, g, b)`, `#rrggbb`) as an opaque Android colour; `fallback` when it
     *  is neither (an empty string: the app's own). */
    /** Material You (Android 12+): the wallpaper's colours as Material 3 picks them for a dark or light scheme —
     *  {accent (primary: accent1 200 / 600), bars (surface: neutral1 900 / 50)} — or null on older Android. The app's
     *  own accent (above), and what the page takes for Kandinsky's own palette (KandinskyActivity Bridge.wallpaper). */
    static int[] wallpaper(Context c, boolean dark) {
        if (android.os.Build.VERSION.SDK_INT < 31) return null;
        android.content.res.Resources r = c.getResources();
        return new int[] {
            r.getColor(dark ? android.R.color.system_accent1_200 : android.R.color.system_accent1_600, null),
            r.getColor(dark ? android.R.color.system_neutral1_900 : android.R.color.system_neutral1_50, null),
        };
    }

    /** `#rrggbb` of a colour (its alpha dropped), as the page writes colours. */
    static String hex(int color) { return String.format(java.util.Locale.ROOT, "#%06x", color & 0xffffff); }

    /** A CSS colour (#rrggbb, rgb(), rgba() with its alpha kept) as ARGB; `fallback` when it is none. */
    static int cssColor(String css, int fallback) {
        if (css == null) return fallback;
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("rgba\\(\\s*(\\d+)[ ,]+(\\d+)[ ,]+(\\d+)[ ,/]+([0-9.]+)").matcher(css.trim());
        if (m.find()) {
            try {
                int a = Math.round(Math.max(0, Math.min(1, Float.parseFloat(m.group(4)))) * 255);
                return a << 24 | Integer.parseInt(m.group(1)) << 16 | Integer.parseInt(m.group(2)) << 8 | Integer.parseInt(m.group(3));
            } catch (NumberFormatException e) { return fallback; }
        }
        return parseCss(css, fallback);
    }

    public static int parseCss(String css, int fallback) {
        if (css == null) return fallback;
        String c = css.trim();
        try {
            if (c.matches("#[0-9a-fA-F]{6}")) return 0xff000000 | Integer.parseInt(c.substring(1), 16);
            java.util.regex.Matcher m = java.util.regex.Pattern.compile("rgba?\\(\\s*(\\d+)[ ,]+(\\d+)[ ,]+(\\d+)(?:[ ,/]+([0-9.]+))?").matcher(c);
            // a see-through colour is no colour of its own (an unstyled page says rgba(0, 0, 0, 0)): never black
            if (m.find() && m.group(4) != null && Float.parseFloat(m.group(4)) == 0f) return fallback;
            if (m.reset().find()) return 0xff000000 | Integer.parseInt(m.group(1)) << 16 | Integer.parseInt(m.group(2)) << 8 | Integer.parseInt(m.group(3));
        } catch (NumberFormatException e) { /* not a colour */ }
        return fallback;
    }
}
