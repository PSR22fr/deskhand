// Windows side of Deskhand: screenshots, input and UI Automation. C# 5 (Windows PowerShell compiler).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Automation;

namespace Deskhand {
  public static class Worker {
    [StructLayout(LayoutKind.Sequential)] struct POINT { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }
    [StructLayout(LayoutKind.Sequential)] struct MOUSE { public int dx, dy; public uint data, flags, time; public IntPtr extra; }
    [StructLayout(LayoutKind.Sequential)] struct KEYBD { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
    [StructLayout(LayoutKind.Explicit)] struct UNION { [FieldOffset(0)] public MOUSE m; [FieldOffset(0)] public KEYBD k; }
    [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public UNION u; }
    delegate bool EnumProc(IntPtr h, IntPtr l);

    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr v);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr v);
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
    [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] i, int size);
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc p, IntPtr l);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] static extern short VkKeyScan(char c);
    [StructLayout(LayoutKind.Sequential)] struct ICONINFO { public bool icon; public int hx, hy; public IntPtr mask, color; }
    [DllImport("user32.dll")] static extern bool GetIconInfo(IntPtr h, out ICONINFO i);
    [DllImport("user32.dll")] static extern IntPtr CreateIconIndirect(ref ICONINFO i);
    [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr h);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr h);
    [DllImport("user32.dll", SetLastError = true)] static extern bool SetSystemCursor(IntPtr h, uint id);
    [DllImport("user32.dll")] static extern bool SystemParametersInfo(uint a, uint b, IntPtr c, uint d);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int s);

    static readonly IntPtr PerMonitorV2 = new IntPtr(-4);
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };

    static Dictionary<string, object> D(params object[] kv) {
      var d = new Dictionary<string, object>();
      for (int i = 0; i < kv.Length; i += 2) d[(string)kv[i]] = kv[i + 1];
      return d;
    }
    static int I(Dictionary<string, object> r, string k, int def) {
      object v; return r.TryGetValue(k, out v) && v != null ? Convert.ToInt32(v) : def;
    }
    static string S(Dictionary<string, object> r, string k) {
      object v; return r.TryGetValue(k, out v) && v != null ? v.ToString() : "";
    }

    public static void Run() {
      SetProcessDpiAwarenessContext(PerMonitorV2);
      SetThreadDpiAwarenessContext(PerMonitorV2);
      var stdin = new StreamReader(Console.OpenStandardInput(), Encoding.UTF8);
      var stdout = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true };
      stdout.WriteLine("{\"ready\":true}");
      string line;
      while ((line = stdin.ReadLine()) != null) {
        object id = null; Dictionary<string, object> res;
        try {
          var req = Json.Deserialize<Dictionary<string, object>>(line);
          id = req["id"];
          res = Handle(S(req, "op"), req);
        } catch (Exception e) { res = D("error", e.Message); }
        res["id"] = id;
        stdout.WriteLine(Json.Serialize(res));
      }
      Skin(false); // the app closed or crashed: give the user's own cursors back
    }

    static Dictionary<string, object> Handle(string op, Dictionary<string, object> r) {
      switch (op) {
        case "shot": return Shot(I(r, "width", 1280));
        case "cursor": { POINT p; GetCursorPos(out p); return D("x", p.X, "y", p.Y); }
        case "skin": { object on; return D("ok", Skin(r.TryGetValue("on", out on) && on is bool && (bool)on)); }
        case "move": Glide(I(r, "x", 0), I(r, "y", 0)); return D("ok", true);
        case "click": Click(I(r, "x", 0), I(r, "y", 0), S(r, "button"), I(r, "count", 1)); return D("ok", true);
        case "drag": Drag(I(r, "x", 0), I(r, "y", 0), I(r, "x2", 0), I(r, "y2", 0)); return D("ok", true);
        case "scroll": Glide(I(r, "x", 0), I(r, "y", 0)); Wheel(I(r, "dx", 0), I(r, "dy", 0)); return D("ok", true);
        case "type": TypeText(S(r, "text")); return D("ok", true);
        case "key": Combo(S(r, "keys")); return D("ok", true);
        case "active": return Describe(GetForegroundWindow());
        case "windows": return D("windows", Windows());
        case "focus": return Focus(S(r, "title"));
        case "raise": return Raise(new IntPtr(I(r, "hwnd", 0)));
        case "at": return Timed(delegate { return At(I(r, "x", 0), I(r, "y", 0)); }, 900);
        case "focused": return Timed(delegate { return Info(AutomationElement.FocusedElement); }, 900);
        case "elements": return Timed(Elements, 2500);
      }
      throw new Exception("unknown op " + op);
    }

    // UI Automation can hang on a busy app, so it never runs without a deadline.
    static Dictionary<string, object> Timed(Func<Dictionary<string, object>> f, int ms) {
      var t = Task.Run(delegate { SetThreadDpiAwarenessContext(PerMonitorV2); return f(); });
      try { if (t.Wait(ms)) return t.Result; }
      catch (AggregateException e) { return D("unknown", true, "reason", e.InnerException.Message); }
      return D("unknown", true, "reason", "timed out");
    }

    static Dictionary<string, object> Shot(int width) {
      int w = GetSystemMetrics(0), h = GetSystemMetrics(1);
      int sw = Math.Min(width, w), sh = (int)Math.Round(h * (sw / (double)w));
      using (var full = new Bitmap(w, h, PixelFormat.Format24bppRgb))
      using (var small = new Bitmap(sw, sh, PixelFormat.Format24bppRgb)) {
        using (var g = Graphics.FromImage(full)) g.CopyFromScreen(0, 0, 0, 0, new Size(w, h));
        using (var g = Graphics.FromImage(small)) {
          g.InterpolationMode = InterpolationMode.HighQualityBicubic;
          g.DrawImage(full, 0, 0, sw, sh);
        }
        ImageCodecInfo jpg = null;
        foreach (var c in ImageCodecInfo.GetImageEncoders()) if (c.MimeType == "image/jpeg") jpg = c;
        var ep = new EncoderParameters(1);
        ep.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 78L);
        using (var ms = new MemoryStream()) {
          small.Save(ms, jpg, ep);
          return D("data", Convert.ToBase64String(ms.ToArray()), "w", sw, "h", sh, "screenW", w, "screenH", h);
        }
      }
    }

    static void Send(params INPUT[] a) {
      if (SendInput((uint)a.Length, a, Marshal.SizeOf(typeof(INPUT))) != a.Length)
        throw new Exception("Windows blocked the input. The window may be running as administrator.");
    }
    static INPUT M(uint flags, int data) {
      var i = new INPUT { type = 0 }; i.u.m.flags = flags; i.u.m.data = unchecked((uint)data); return i;
    }
    static INPUT K(ushort vk, bool up) {
      var i = new INPUT { type = 1 }; i.u.k.vk = vk;
      bool ext = (vk >= 0x21 && vk <= 0x28) || vk == 0x2D || vk == 0x2E || vk == 0x5B;
      i.u.k.flags = (up ? 2u : 0u) | (ext ? 1u : 0u); return i;
    }
    static INPUT U(char c, bool up) {
      var i = new INPUT { type = 1 }; i.u.k.scan = c; i.u.k.flags = 4u | (up ? 2u : 0u); return i;
    }

    // A Claude-orange pointer while Deskhand works. SPI_SETCURSORS reloads whatever cursors the user has chosen.
    static bool Skin(bool on) {
      if (!on) return SystemParametersInfo(0x57, 0, IntPtr.Zero, 0);
      bool ok = true;
      foreach (uint id in new uint[] { 32512, 32649 }) { // arrow, link hand
        IntPtr c = ClaudeCursor();
        if (c == IntPtr.Zero || !SetSystemCursor(c, id)) ok = false; // Windows owns c afterwards
      }
      return ok;
    }
    static IntPtr ClaudeCursor() {
      int n = Math.Max(40, GetSystemMetrics(13) * 5 / 4); float k = n / 40f;
      using (var b = new Bitmap(n, n, PixelFormat.Format32bppArgb)) {
        using (var g = Graphics.FromImage(b))
        using (var path = new GraphicsPath()) {
          g.SmoothingMode = SmoothingMode.AntiAlias;
          path.AddPolygon(new[] { new PointF(3*k, 3*k), new PointF(33*k, 15*k), new PointF(19*k, 20*k), new PointF(14*k, 34*k) });
          using (var fill = new LinearGradientBrush(new PointF(0, 0), new PointF(28*k, 32*k), Color.FromArgb(244, 168, 132), Color.FromArgb(204, 88, 48)))
          using (var edge = new Pen(Color.White, 3*k) { LineJoin = LineJoin.Round })
          using (var rim = new Pen(Color.FromArgb(150, 84, 34, 16), 5*k) { LineJoin = LineJoin.Round }) {
            g.DrawPath(rim, path); g.DrawPath(edge, path); g.FillPath(fill, path);
          }
        }
        IntPtr icon = b.GetHicon(); ICONINFO i;
        if (!GetIconInfo(icon, out i)) { DestroyIcon(icon); return IntPtr.Zero; }
        i.icon = false; i.hx = i.hy = (int)(2*k);
        IntPtr c = CreateIconIndirect(ref i);
        DeleteObject(i.mask); DeleteObject(i.color); DestroyIcon(icon);
        return c;
      }
    }

    static void Glide(int x, int y) {
      POINT p; GetCursorPos(out p);
      const int n = 14;
      for (int i = 1; i <= n; i++) {
        double t = i / (double)n; t = t * t * (3 - 2 * t);
        SetCursorPos((int)Math.Round(p.X + (x - p.X) * t), (int)Math.Round(p.Y + (y - p.Y) * t));
        Thread.Sleep(9);
      }
      SetCursorPos(x, y); Thread.Sleep(30);
    }
    static void Click(int x, int y, string button, int count) {
      Glide(x, y);
      uint down = button == "right" ? 8u : button == "middle" ? 0x20u : 2u;
      for (int i = 0; i < Math.Max(1, Math.Min(3, count)); i++) {
        Send(M(down, 0)); Thread.Sleep(25); Send(M(down * 2, 0)); Thread.Sleep(50);
      }
    }
    static void Drag(int x, int y, int x2, int y2) {
      Glide(x, y); Send(M(2, 0)); Thread.Sleep(80);
      try { Glide(x2, y2); Thread.Sleep(80); } finally { Send(M(4, 0)); }
    }
    static void Wheel(int dx, int dy) {
      for (int i = 0; i < Math.Abs(dy); i++) { Send(M(0x800, dy > 0 ? -120 : 120)); Thread.Sleep(18); }
      for (int i = 0; i < Math.Abs(dx); i++) { Send(M(0x1000, dx > 0 ? 120 : -120)); Thread.Sleep(18); }
    }
    static void TypeText(string s) {
      foreach (char c in s.Replace("\r\n", "\n")) {
        if (c == '\n') Send(K(0x0D, false), K(0x0D, true));
        else if (c == '\t') Send(K(9, false), K(9, true));
        else Send(U(c, false), U(c, true));
        Thread.Sleep(4);
      }
    }

    static readonly Dictionary<string, ushort> Vk = new Dictionary<string, ushort> {
      {"ctrl",0x11},{"control",0x11},{"shift",0x10},{"alt",0x12},{"win",0x5B},{"enter",0x0D},{"return",0x0D},
      {"tab",9},{"esc",0x1B},{"escape",0x1B},{"space",0x20},{"backspace",8},{"delete",0x2E},{"del",0x2E},
      {"insert",0x2D},{"home",0x24},{"end",0x23},{"pageup",0x21},{"pagedown",0x22},{"left",0x25},{"up",0x26},
      {"right",0x27},{"down",0x28},{"plus",0xBB},{"minus",0xBD},{"printscreen",0x2C},{"menu",0x5D}
    };
    static void Combo(string keys) {
      var vks = new List<ushort>();
      foreach (var raw in keys.ToLowerInvariant().Split('+')) {
        var k = raw.Trim(); ushort v; int f;
        if (Vk.TryGetValue(k, out v)) vks.Add(v);
        else if (k.Length > 1 && k[0] == 'f' && int.TryParse(k.Substring(1), out f) && f >= 1 && f <= 24) vks.Add((ushort)(0x6F + f));
        else if (k.Length == 1 && VkKeyScan(k[0]) != -1) vks.Add((ushort)(VkKeyScan(k[0]) & 0xFF));
        else throw new Exception("unknown key: " + raw);
      }
      int held = 0;
      try { foreach (var v in vks) { Send(K(v, false)); held++; Thread.Sleep(12); } }
      finally { for (int i = held - 1; i >= 0; i--) Send(K(vks[i], true)); }
    }

    static Dictionary<string, object> Describe(IntPtr h) {
      var sb = new StringBuilder(400); GetWindowText(h, sb, 400);
      RECT r; GetWindowRect(h, out r); uint pid; GetWindowThreadProcessId(h, out pid);
      string name = ""; try { name = Process.GetProcessById((int)pid).ProcessName; } catch { }
      return D("title", sb.ToString(), "process", name, "pid", (int)pid, "hwnd", h.ToInt32(), "minimized", IsIconic(h),
               "x", r.L, "y", r.T, "w", r.R - r.L, "h", r.B - r.T);
    }
    static List<IntPtr> Handles() {
      var list = new List<IntPtr>();
      EnumWindows(delegate(IntPtr h, IntPtr l) {
        int cloaked; DwmGetWindowAttribute(h, 14, out cloaked, 4);
        var sb = new StringBuilder(8);
        if (IsWindowVisible(h) && cloaked == 0 && GetWindowText(h, sb, 8) > 0) list.Add(h);
        return true;
      }, IntPtr.Zero);
      return list;
    }
    static List<object> Windows() {
      var o = new List<object>(); foreach (var h in Handles()) o.Add(Describe(h)); return o;
    }
    static Dictionary<string, object> Focus(string title) {
      foreach (var h in Handles()) {
        var d = Describe(h);
        if (((string)d["title"] + " " + d["process"]).IndexOf(title, StringComparison.OrdinalIgnoreCase) < 0) continue;
        return Raise(h);
      }
      throw new Exception("no open window matches \"" + title + "\"");
    }

    static Dictionary<string, object> Raise(IntPtr h) {
      if (IsIconic(h)) ShowWindow(h, 9);
      // Windows only lets a process that just sent input change the foreground window.
      Send(K(0x12, false), K(0x12, true));
      SetForegroundWindow(h); Thread.Sleep(200);
      return Describe(GetForegroundWindow());
    }

    static string Kind(AutomationElement e) { return e.Current.ControlType.ProgrammaticName.Replace("ControlType.", ""); }
    static Dictionary<string, object> Info(AutomationElement e) {
      return D("name", e.Current.Name ?? "", "kind", Kind(e), "password", e.Current.IsPassword);
    }
    static Dictionary<string, object> At(int x, int y) {
      var e = AutomationElement.FromPoint(new System.Windows.Point(x, y));
      var d = Info(e);
      // Button text is often its own element, so report the button around it too.
      var p = TreeWalker.ControlViewWalker.GetParent(e);
      if (p != null) {
        var k = Kind(p);
        if (k == "Button" || k == "MenuItem" || k == "Hyperlink" || k == "SplitButton") d["parent"] = p.Current.Name ?? "";
      }
      return d;
    }
    static Dictionary<string, object> Elements() {
      var root = AutomationElement.FromHandle(GetForegroundWindow());
      var kinds = new[] { ControlType.Button, ControlType.Edit, ControlType.Hyperlink, ControlType.MenuItem, ControlType.TabItem,
        ControlType.CheckBox, ControlType.RadioButton, ControlType.ComboBox, ControlType.ListItem, ControlType.TreeItem, ControlType.SplitButton, ControlType.Document };
      var ors = new List<Condition>();
      foreach (var k in kinds) ors.Add(new PropertyCondition(AutomationElement.ControlTypeProperty, k));
      var cond = new AndCondition(new PropertyCondition(AutomationElement.IsOffscreenProperty, false), new OrCondition(ors.ToArray()));
      var cache = new CacheRequest();
      cache.Add(AutomationElement.NameProperty); cache.Add(AutomationElement.ControlTypeProperty);
      cache.Add(AutomationElement.BoundingRectangleProperty); cache.Add(AutomationElement.IsEnabledProperty);
      var o = new List<object>();
      using (cache.Activate()) {
        foreach (AutomationElement e in root.FindAll(TreeScope.Descendants, cond)) {
          var b = e.Cached.BoundingRectangle;
          if (b.IsEmpty || b.Width < 3 || b.Height < 3) continue;
          var n = e.Cached.Name ?? ""; if (n.Length > 80) n = n.Substring(0, 80);
          o.Add(D("name", n, "kind", e.Cached.ControlType.ProgrammaticName.Replace("ControlType.", ""), "enabled", e.Cached.IsEnabled,
                  "x", (int)(b.X + b.Width / 2), "y", (int)(b.Y + b.Height / 2)));
          if (o.Count >= 150) break;
        }
      }
      return D("elements", o);
    }
  }
}
