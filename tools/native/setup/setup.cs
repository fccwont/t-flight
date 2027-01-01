// The setup of the game for Windows: one program with the game behind it (pack.py makes it). It unpacks into the user's own programs folder, so
// nobody is asked for an administrator. Map files (T-Flight-Earth-*.zip) that lie beside it or in the downloads folder are put in as well.
// Written for the C# compiler that is part of every Windows (C# 5); nothing has to be installed for it.
//   --dir=FOLDER --quiet [--log=FILE]   without a window and without shortcuts (tests)
//   --nolink                            the window, but no shortcuts (tests)
//   --shot=FILE --state=ready|work|done|bad   a picture of the window (tests)
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("T-Flight Kurulum")]
[assembly: AssemblyProduct("T-Flight")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: TargetFramework(".NETFramework,Version=v4.6")]

class Trouble : Exception { public Trouble(string text) : base(text) { } }          // something the player can do something about: the text is for them

// What is behind the program: [blocks][list][32 bytes: where the list is, its sizes, its sum, "TFSETUP1"]
sealed unsafe class Package
{
    public struct Block { public long At; public int Packed, Raw, How; public uint Sum; }
    public sealed class Item { public string Name; public long Size; public int Block, At; }
    public struct Piece { public Item Of; public long To; public int At, Count; }
    public readonly string File, Id;
    public readonly Block[] Blocks;
    public readonly Item[] Items;
    public readonly List<Piece>[] Pieces;
    public readonly HashSet<string> Names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    public const string Broken = "Kurulum dosyası eksik ya da bozuk inmiş. Yeniden indir.";

    public Package(string file)
    {
        File = file;
        using (var f = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read))
        {
            if (f.Length < 64) throw new Trouble(Broken);
            f.Position = f.Length - 32;
            var end = new BinaryReader(f).ReadBytes(32);
            if (Encoding.ASCII.GetString(end, 24, 8) != "TFSETUP1") throw new Trouble(Broken);
            long at = BitConverter.ToInt64(end, 0); int packed = BitConverter.ToInt32(end, 8), raw = BitConverter.ToInt32(end, 12); uint sum = BitConverter.ToUInt32(end, 16);
            if (at < 0 || packed <= 0 || raw <= 0 || at + packed + 32 != f.Length) throw new Trouble(Broken);
            var list = new byte[raw + Lzma.Spare]; var b = new byte[packed + Lzma.Spare];
            f.Position = at; Full(f, b, packed);
            fixed (byte* s = b, d = list) { Lzma.Unpack(s, packed, d, raw); if (Lzma.Sum(d, raw, 0) != sum) throw new Trouble(Broken); }
            Id = sum.ToString("x8") + "-" + f.Length;
            var r = new BinaryReader(new MemoryStream(list, 0, raw), Encoding.UTF8);
            Blocks = new Block[r.ReadInt32()]; Pieces = new List<Piece>[Blocks.Length];
            for (int i = 0; i < Blocks.Length; i++) { Blocks[i] = new Block { At = r.ReadInt64(), Packed = r.ReadInt32(), Raw = r.ReadInt32(), Sum = r.ReadUInt32(), How = r.ReadInt32() }; Pieces[i] = new List<Piece>(); }
            Items = new Item[r.ReadInt32()];
            for (int i = 0; i < Items.Length; i++)
            {
                var t = Items[i] = new Item { Name = Encoding.UTF8.GetString(r.ReadBytes(r.ReadUInt16())), Size = r.ReadInt64(), Block = r.ReadInt32(), At = r.ReadInt32() };
                Names.Add(t.Name);
                int k = t.Block, from = t.At; long done = 0;
                do
                {
                    int n = (int)Math.Min(t.Size - done, Blocks[k].Raw - from);
                    Pieces[k].Add(new Piece { Of = t, To = done, At = from, Count = n });
                    done += n; k++; from = 0;
                } while (done < t.Size);
            }
        }
    }
    public static void Full(Stream f, byte[] to, int n)
    {
        for (int at = 0; at < n;) { int k = f.Read(to, at, n - at); if (k <= 0) throw new Trouble(Broken); at += k; }
    }
}

// A map file: a zip without a password below 4 GB, its list read by hand (the .NET of Windows neither checks the sums nor reads with several threads).
sealed class MapZip
{
    public struct Entry { public MapZip In; public string Name; public long At; public int Packed, Size, How; public uint Sum, Time; }
    public readonly string File, Id;
    public readonly List<Entry> Entries = new List<Entry>();
    public readonly List<string> Regions = new List<string>();

    public unsafe MapZip(string file)
    {
        File = file;
        using (var f = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read))
        {
            int n = (int)Math.Min(f.Length, 70000); var b = new byte[n];
            f.Position = f.Length - n; Package.Full(f, b, n);
            int e = n - 22; while (e >= 0 && BitConverter.ToUInt32(b, e) != 0x06054b50) e--;
            if (e < 0) throw new InvalidDataException();
            int count = BitConverter.ToUInt16(b, e + 10); uint size = BitConverter.ToUInt32(b, e + 12), at = BitConverter.ToUInt32(b, e + 16);
            if (at == 0xFFFFFFFF || size > 1 << 28 || at + (long)size > f.Length) throw new InvalidDataException();
            var c = new byte[size]; f.Position = at; Package.Full(f, c, (int)size);
            fixed (byte* p = c) Id = Lzma.Sum(p, size, 0).ToString("x8") + "-" + f.Length;
            for (int i = 0, o = 0; i < count; i++)
            {
                if (o + 46 > c.Length || BitConverter.ToUInt32(c, o) != 0x02014b50) throw new InvalidDataException();
                int nn = BitConverter.ToUInt16(c, o + 28), x = BitConverter.ToUInt16(c, o + 30), m = BitConverter.ToUInt16(c, o + 32);
                var t = new Entry { In = this, How = BitConverter.ToUInt16(c, o + 10), Time = BitConverter.ToUInt32(c, o + 12), Sum = BitConverter.ToUInt32(c, o + 16), Packed = BitConverter.ToInt32(c, o + 20), Size = BitConverter.ToInt32(c, o + 24), At = BitConverter.ToUInt32(c, o + 42), Name = Encoding.UTF8.GetString(c, o + 46, nn).Replace('\\', '/') };
                o += 46 + nn + x + m;
                if (t.Name.EndsWith("/") || t.Name.Contains("..") || t.Name.Contains(":") || t.Name.StartsWith("/")) continue;
                if (t.Packed < 0 || t.Size < 0 || (t.How != 0 && t.How != 8)) throw new InvalidDataException();
                Entries.Add(t);
                if (t.Name.StartsWith("packs/") && t.Name.EndsWith(".json")) Regions.Add(t.Name.Substring(6, t.Name.Length - 11));
            }
        }
    }
}

// Puts everything into the folder. The window only looks at the numbers.
sealed unsafe class Work
{
    public readonly Package Game;
    public string Folder;
    public List<MapZip> Maps = new List<MapZip>();
    public long Total = 1, Done;
    public volatile bool Stop, Map;
    public volatile Exception Error;
    public const string Note = "kurulum.txt", MapFolder = "scenery/earth/";
    public Work(Package game) { Game = game; }

    string Full(string name) { return Path.Combine(Folder, name.Replace('/', '\\')); }
    static long Size(string file) { var i = new FileInfo(file); return i.Exists ? i.Length : -1; }

    List<MapZip.Entry> wanted = new List<MapZip.Entry>();
    bool[] skip;
    // What is to do, and how much room it takes.
    public long Plan()
    {
        var known = new HashSet<string>();
        try { if (File.Exists(Full(Note))) foreach (var l in File.ReadAllLines(Full(Note))) known.Add(l.Trim()); } catch (IOException) { }
        bool same = known.Contains("oyun " + Game.Id);
        long total = 0, room = 0;
        skip = new bool[Game.Blocks.Length];
        var there = new Dictionary<Package.Item, long>();
        foreach (var i in Game.Items) there[i] = Size(Full(i.Name));
        for (int k = 0; k < skip.Length; k++)
        {
            skip[k] = same;
            if (same) foreach (var p in Game.Pieces[k]) if (there[p.Of] != p.Of.Size) { skip[k] = false; break; }
            if (!skip[k]) total += Game.Blocks[k].Raw;
        }
        foreach (var i in Game.Items) room += Math.Max(0, i.Size - Math.Max(0, there[i]));
        // the same map square can be in several files (an older one from before): the newest one counts, and what the setup brings itself before all
        var best = new Dictionary<string, MapZip.Entry>(StringComparer.OrdinalIgnoreCase);
        foreach (var z in Maps)
            foreach (var e in z.Entries)
            {
                MapZip.Entry other;
                if (Game.Names.Contains(MapFolder + e.Name)) continue;
                if (!best.TryGetValue(e.Name, out other) || other.Time < e.Time) best[e.Name] = e;
            }
        wanted.Clear();
        foreach (var e in best.Values)
        {
            long has = Size(Full(MapFolder + e.Name));
            if (has == e.Size && known.Contains("harita " + e.In.Id)) continue;
            wanted.Add(e); total += e.Size; room += Math.Max(0, e.Size - Math.Max(0, has));
        }
        Total = Math.Max(1, total);
        return room;
    }

    public void Run()
    {
        try
        {
            Done = 0; Error = null; Stop = false; Map = false;
            Directory.CreateDirectory(Folder);
            foreach (var exe in new[] { "T-Flight.exe", "T-Flight-OpenGL.exe" })
                if (File.Exists(Full(exe)))
                    try { using (new FileStream(Full(exe), FileMode.Open, FileAccess.ReadWrite, FileShare.None)) { } }
                    catch (IOException) { throw new Trouble("Oyun şu an açık. Oyunu kapatıp yeniden dene."); }
            long room = Plan(), free = Free(Folder);
            if (free >= 0 && free < room + (64L << 20)) throw new Trouble("Diskte yer yetmiyor: " + Gb(room) + " gerekli, " + Gb(free) + " boş. Yer aç ya da başka bir klasör seç.");
            var old = new List<string>();
            if (File.Exists(Full(Note))) { old.AddRange(File.ReadAllLines(Full(Note))); File.Delete(Full(Note)); }
            bool same = old.Contains("oyun " + Game.Id);

            var folders = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var i in Game.Items) folders.Add(Path.GetDirectoryName(Full(i.Name)));
            foreach (var e in wanted) folders.Add(Path.GetDirectoryName(Full(MapFolder + e.Name)));
            foreach (var d in folders) Directory.CreateDirectory(d);

            int next = -1, biggest = 0;
            foreach (var b in Game.Blocks) biggest = Math.Max(biggest, Math.Max(b.Packed, b.Raw));
            Together(() =>
            {
                var packed = new byte[biggest + Lzma.Spare]; var raw = new byte[biggest + Lzma.Spare];
                using (var f = new FileStream(Game.File, FileMode.Open, FileAccess.Read, FileShare.Read, 1))
                    for (int k; !Halt && (k = Interlocked.Increment(ref next)) < Game.Blocks.Length;)
                        if (!skip[k]) One(f, k, packed, raw);
            });
            Map = true;
            // small map files are taken in runs: one reading, many files
            wanted.Sort((a, b) => a.In != b.In ? string.CompareOrdinal(a.In.File, b.In.File) : a.At.CompareTo(b.At));
            var runs = new List<int>(); long begin = 0;
            for (int i = 0; i < wanted.Count; i++)
                if (i == 0 || wanted[i].In != wanted[i - 1].In || wanted[i].At + wanted[i].Packed - begin > 4 << 20 || wanted[i].At - wanted[i - 1].At - wanted[i - 1].Packed > 1 << 20) { runs.Add(i); begin = wanted[i].At; }
            next = -1;
            Together(() =>
            {
                FileStream f = null; var b = new byte[0];
                try
                {
                    for (int k; !Halt && (k = Interlocked.Increment(ref next)) < runs.Count;)
                    {
                        int from = runs[k], to = k + 1 < runs.Count ? runs[k + 1] : wanted.Count;
                        if (f == null || f.Name != wanted[from].In.File) { if (f != null) f.Dispose(); f = new FileStream(wanted[from].In.File, FileMode.Open, FileAccess.Read, FileShare.Read, 1); }
                        Several(f, from, to, ref b);
                    }
                }
                finally { if (f != null) f.Dispose(); }
            });
            if (Error == null && !Stop)
            {
                var say = new List<string> { "oyun " + Game.Id };
                if (same) foreach (var l in old) if (l.StartsWith("harita ")) say.Add(l);
                foreach (var z in Maps) if (!say.Contains("harita " + z.Id)) say.Add("harita " + z.Id);
                File.WriteAllLines(Full(Note), say.ToArray());
            }
        }
        catch (Exception e) { if (Error == null) Error = e; }
    }
    bool Halt { get { return Stop || Error != null; } }

    void Together(ThreadStart job)
    {
        if (Halt) return;
        var all = new Thread[Math.Max(2, Math.Min(6, Environment.ProcessorCount - 2))];
        for (int i = 0; i < all.Length; i++)
        {
            all[i] = new Thread(() => { try { job(); } catch (Exception e) { lock (this) if (Error == null) Error = e; } }, 1 << 20);
            all[i].IsBackground = true; all[i].Start();
        }
        foreach (var t in all) t.Join();
    }
    void One(FileStream f, int k, byte[] packed, byte[] raw)
    {
        var b = Game.Blocks[k]; var from = b.How == 0 ? raw : packed;
        f.Position = b.At; Package.Full(f, from, b.Packed); Array.Clear(from, b.Packed, Lzma.Spare);
        fixed (byte* s = packed, d = raw)
        {
            try { if (b.How == 1) Lzma.Unpack(s, b.Packed, d, b.Raw); } catch (InvalidDataException) { throw new Trouble(Package.Broken); }
            if (Lzma.Sum(d, b.Raw, 0) != b.Sum) throw new Trouble(Package.Broken);
        }
        foreach (var p in Game.Pieces[k])
        {
            if (Halt) return;
            using (var o = new FileStream(Full(p.Of.Name), FileMode.OpenOrCreate, FileAccess.Write, FileShare.ReadWrite, 1))
            {
                if (p.To == 0 && o.Length != p.Of.Size) o.SetLength(p.Of.Size);
                o.Position = p.To; o.Write(raw, p.At, p.Count);
            }
            Interlocked.Add(ref Done, p.Count);
        }
    }
    void Several(FileStream f, int from, int to, ref byte[] b)
    {
        var last = wanted[to - 1]; long at = wanted[from].At; var bad = new Trouble("Harita dosyası bozuk inmiş, yeniden indir: " + Path.GetFileName(last.In.File));
        int n = (int)Math.Min(last.At + last.Packed + 30 + 1024 - at, f.Length - at);
        if (b.Length < n) b = new byte[n + (1 << 20)];
        f.Position = at; Package.Full(f, b, n);
        for (int i = from; i < to && !Halt; i++)
        {
            var e = wanted[i]; int o = (int)(e.At - at);
            if (o + 30 > n || BitConverter.ToUInt32(b, o) != 0x04034b50) throw bad;
            o += 30 + BitConverter.ToUInt16(b, o + 26) + BitConverter.ToUInt16(b, o + 28);
            if (o + e.Packed > n) throw bad;
            var data = b; int start = o;
            if (e.How == 8)
            {
                data = new byte[e.Size]; start = 0;
                try { using (var d = new DeflateStream(new MemoryStream(b, o, e.Packed), CompressionMode.Decompress)) Package.Full(d, data, e.Size); } catch (InvalidDataException) { throw bad; } catch (Trouble) { throw bad; }
            }
            if (e.Size > 0) fixed (byte* p = data) if (Lzma.Sum(p + start, e.Size, 0) != e.Sum) throw bad;
            using (var w = new FileStream(Full(MapFolder + e.Name), FileMode.Create, FileAccess.Write, FileShare.Read, 1)) w.Write(data, start, e.Size);
            Interlocked.Add(ref Done, e.Size);
        }
    }

    public static string Gb(long n) { return (n / 1e9).ToString(n < 10000000000L ? "0.0" : "0", System.Globalization.CultureInfo.GetCultureInfo("tr-TR")) + " GB"; }
    public static long Free(string folder) { try { return new DriveInfo(Path.GetPathRoot(Path.GetFullPath(folder))).AvailableFreeSpace; } catch (ArgumentException) { return -1; } catch (IOException) { return -1; } }
}

static class Shell
{
    [ComImport, Guid("00021401-0000-0000-C000-000000000046")] class Link { }
    [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("000214F9-0000-0000-C000-000000000046")]
    interface ILink
    {
        void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int n, IntPtr d, uint f); void GetIDList(out IntPtr p); void SetIDList(IntPtr p);
        void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int n); void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string s);
        void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int n); void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string s);
        void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int n); void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string s);
        void GetHotkey(out short k); void SetHotkey(short k); void GetShowCmd(out int c); void SetShowCmd(int c);
        void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int n, out int i); void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string s, int i);
        void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string s, uint r); void Resolve(IntPtr h, uint f); void SetPath([MarshalAs(UnmanagedType.LPWStr)] string s);
    }
    public static bool Shortcut(string file, string target)
    {
        try
        {
            var l = (ILink)new Link();
            l.SetPath(target); l.SetWorkingDirectory(Path.GetDirectoryName(target)); l.SetIconLocation(target, 0); l.SetDescription("T-Flight");
            ((System.Runtime.InteropServices.ComTypes.IPersistFile)l).Save(file, true);
            return true;
        }
        catch (Exception) { return false; }
    }
    [DllImport("shell32.dll")] static extern int SHGetKnownFolderPath([MarshalAs(UnmanagedType.LPStruct)] Guid id, uint flags, IntPtr who, out IntPtr path);
    public static string Downloads()
    {
        IntPtr p;
        if (SHGetKnownFolderPath(new Guid("374DE290-123F-4565-9164-39C4925E467B"), 0, IntPtr.Zero, out p) != 0) return null;
        try { return Marshal.PtrToStringUni(p); } finally { Marshal.FreeCoTaskMem(p); }
    }
}

sealed class Window : Form
{
    static readonly Color Back = Color.FromArgb(27, 28, 30), Line = Color.FromArgb(46, 48, 51), Ink = Color.FromArgb(230, 231, 232), Dim = Color.FromArgb(154, 157, 162), Blue = Color.FromArgb(61, 143, 209), Warn = Color.FromArgb(232, 169, 46), Bad = Color.FromArgb(224, 87, 75), Good = Color.FromArgb(76, 187, 108);
    static readonly string[,] Names = { { "marmara", "Marmara" }, { "ege", "Ege" }, { "akdeniz", "Akdeniz" }, { "ic-anadolu", "İç Anadolu" }, { "karadeniz", "Karadeniz" }, { "dogu-anadolu", "Doğu Anadolu" }, { "guneydogu-anadolu", "Güneydoğu Anadolu" }, { "yunanistan", "Yunanistan" } };
    public const string Title = "T-Flight R++";
    public bool NoLink;
    readonly Work work;
    readonly Image head;
    readonly Button go, other;
    readonly System.Windows.Forms.Timer clock = new System.Windows.Forms.Timer();
    readonly float k;
    Thread thread;
    Stopwatch since = new Stopwatch();
    string state = "ready", said = "", left = "";
    string have = "", miss = "", broken = "", room = "";
    readonly Dictionary<string, MapZip> read = new Dictionary<string, MapZip>();
    int ticks;
    double shown;

    public Window(Work w)
    {
        work = w;
        using (var g = CreateGraphics()) k = g.DpiX / 96f;
        AutoScaleMode = AutoScaleMode.None;
        Text = "T-Flight Kurulum"; Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        FormBorderStyle = FormBorderStyle.FixedSingle; MaximizeBox = false; StartPosition = FormStartPosition.CenterScreen;
        BackColor = Back; ForeColor = Ink; Font = new Font("Segoe UI", 9.5f); DoubleBuffered = true;
        ClientSize = new Size(P(720), P(448));
        using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("head")) head = Image.FromStream(new MemoryStream(Bytes(s)));
        go = Make("Kur", P(720 - 24 - 132), P(448 - 24 - 38), P(132), P(38), Blue, Color.White); go.Font = new Font("Segoe UI Semibold", 10.5f);
        other = Make("Değiştir", P(720 - 24 - 84), P(262), P(84), P(26), Color.FromArgb(52, 54, 58), Ink);
        go.Click += (a, b) => Press(); other.Click += (a, b) => Choose();
        Look();
        clock.Interval = 50; clock.Tick += (a, b) => Tick(); clock.Start();
        AcceptButton = go;
    }
    int P(float n) { return (int)Math.Round(n * k); }
    static byte[] Bytes(Stream s) { var m = new MemoryStream(); s.CopyTo(m); return m.ToArray(); }
    Button Make(string text, int x, int y, int w, int h, Color back, Color ink)
    {
        var b = new Button { Text = text, Bounds = new Rectangle(x, y, w, h), FlatStyle = FlatStyle.Flat, BackColor = back, ForeColor = ink, UseVisualStyleBackColor = false, Cursor = Cursors.Hand };
        b.FlatAppearance.BorderSize = 0; b.FlatAppearance.MouseOverBackColor = ControlPaint.Light(back, .25f); b.FlatAppearance.MouseDownBackColor = back;
        Controls.Add(b); return b;
    }

    // Which map files are there? Looked up again every two seconds, so a download that has just ended is seen. Only when something is new, all the
    // files of the game are counted again (with the whole map that are 45,000).
    string last = "";
    void Look(bool anyway = true)
    {
        var all = new StringBuilder(work.Folder);
        work.Maps.Clear(); broken = "";
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase); var regions = new HashSet<string>();
        foreach (var d in new[] { Path.GetDirectoryName(Application.ExecutablePath), Shell.Downloads(), Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory) })
        {
            if (string.IsNullOrEmpty(d) || !Directory.Exists(d)) continue;
            string[] files; try { files = Directory.GetFiles(d, "T-Flight-Earth-*.zip"); } catch (Exception) { continue; }
            foreach (var f in files)
            {
                if (!seen.Add(f)) continue;
                try
                {
                    var key = f + "|" + new FileInfo(f).Length; MapZip z; all.Append('|').Append(key);
                    if (!read.TryGetValue(key, out z)) read[key] = z = new MapZip(f);
                    work.Maps.Add(z); regions.UnionWith(z.Regions);
                }
                catch (InvalidDataException) { broken = Path.GetFileName(f); }
                catch (Trouble) { broken = Path.GetFileName(f); }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
        }
        if (!anyway && all.ToString() == last) return;
        last = all.ToString();
        var has = new List<string>(); var not = new List<string>();
        for (int i = 0; i < Names.GetLength(0); i++)
        {
            string id = Names[i, 0], file = Work.MapFolder + "packs/" + id + ".json";
            (regions.Contains(id) || work.Game.Names.Contains(file) || File.Exists(Path.Combine(work.Folder, file)) ? has : not).Add(Names[i, 1]);
        }
        have = not.Count == 0 ? "Türkiye ve Yunanistan, hepsi" : string.Join(", ", has.ToArray());
        if (not.Count > 4 && !has.Contains("Akdeniz") && !has.Contains("Karadeniz")) { bool far = not.Contains("Yunanistan"); not.Clear(); not.Add("Türkiye'nin kalanı"); if (far) not.Add("Yunanistan"); }   // (they come in one file)
        miss = not.Count == 0 ? "" : "Eksik: " + string.Join(", ", not.ToArray()) + ". ";
        long n = work.Plan(), free = Work.Free(work.Folder);
        room = n < 50 << 20 ? "Kurulu, eksik dosya yok" : Work.Gb(n) + " gerekli" + (free >= 0 ? ", " + Work.Gb(free) + " boş" : "");
        Invalidate();
    }
    void Choose()
    {
        using (var d = new FolderBrowserDialog { Description = "Oyun hangi klasöre kurulsun?" })
        {
            if (d.ShowDialog(this) != DialogResult.OK) return;
            var to = d.SelectedPath;
            if (Path.GetFileName(to) != "T-Flight-Rpp") to = Path.Combine(to, "T-Flight-Rpp");
            work.Folder = to; if (state == "bad") state = "ready"; Look();
        }
    }
    void Press()
    {
        if (state == "work") { work.Stop = true; go.Enabled = false; return; }
        if (state == "done")
        {
            try { Process.Start(new ProcessStartInfo(Path.Combine(work.Folder, "T-Flight.exe")) { WorkingDirectory = work.Folder, UseShellExecute = true }); Close(); }
            catch (Exception e) { said = e.Message; state = "bad"; Invalidate(); }
            return;
        }
        Look();
        state = "work"; go.Text = "Vazgeç"; go.BackColor = Color.FromArgb(52, 54, 58); go.FlatAppearance.MouseOverBackColor = Color.FromArgb(64, 66, 71); other.Visible = false; left = ""; shown = 0;
        since.Restart(); thread = new Thread(work.Run) { IsBackground = true }; thread.Start(); Invalidate();
    }
    void Tick()
    {
        ticks++;
        if (state == "ready" && ticks % 40 == 0) Look(false);
        if (state != "work") return;
        double part = (double)Interlocked.Read(ref work.Done) / work.Total, s = since.Elapsed.TotalSeconds;
        shown = Math.Max(shown, Math.Min(1, part));
        if (ticks % 20 == 0 && s > 4 && part > .02) { double r = s / part * (1 - part); left = r > 90 ? "yaklaşık " + Math.Round(r / 60) + " dakika kaldı" : r > 8 ? "yaklaşık " + Math.Ceiling(r / 10) * 10 + " saniye kaldı" : "bitmek üzere"; }
        Invalidate(new Rectangle(0, P(360), ClientSize.Width, ClientSize.Height - P(360)));
        if (thread.IsAlive) return;
        go.Enabled = true; go.BackColor = Blue; go.FlatAppearance.MouseOverBackColor = ControlPaint.Light(Blue, .25f);
        if (work.Error != null || work.Stop)
        {
            state = "bad"; go.Text = "Yeniden dene"; other.Visible = true;
            said = work.Error == null ? "Kurulum durduruldu." : Why(work.Error);
        }
        else
        {
            state = "done"; go.Text = "Oyna";
            var exe = Path.Combine(work.Folder, "T-Flight.exe");
            bool made = !NoLink && Shell.Shortcut(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), Title + ".lnk"), exe);
            if (!NoLink) Shell.Shortcut(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), Title + ".lnk"), exe);
            said = made ? "Masaüstündeki " + Title + " simgesiyle de açabilirsin. İndirdiğin kurulum dosyalarını silebilirsin." : "Oyun şu klasörde: " + work.Folder;
            Look();
        }
        Invalidate();
    }
    public static string Why(Exception e)
    {
        if (e is Trouble) return e.Message;
        if (e is UnauthorizedAccessException) return "Bu klasöre yazılamıyor. Başka bir klasör seç.";
        int code = Marshal.GetHRForException(e) & 0xFFFF;
        if (code == 112 || code == 39) return "Diskte yer kalmadı. Yer aç ya da başka bir klasör seç.";
        return "Kurulamadı: " + e.Message;
    }
    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (state == "work" && e.CloseReason == CloseReason.UserClosing)
        {
            if (MessageBox.Show(this, "Kurulum sürüyor. Yarıda bırakılsın mı?", Text, MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) { e.Cancel = true; return; }
            work.Stop = true; if (thread != null) thread.Join(5000);
        }
        base.OnFormClosing(e);
    }
    void Put(Graphics g, string s, float x, float y, float w, Color c, Font f = null, float h = 22)
    {
        TextRenderer.DrawText(g, s, f ?? Font, new Rectangle(P(x), P(y), P(w), P(h)), c, TextFormatFlags.Left | TextFormatFlags.Top | TextFormatFlags.NoPrefix | (s == work.Folder ? TextFormatFlags.PathEllipsis : TextFormatFlags.EndEllipsis) | (h > 30 ? TextFormatFlags.WordBreak : 0));
    }
    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.InterpolationMode = InterpolationMode.HighQualityBicubic; g.PixelOffsetMode = PixelOffsetMode.Half;
        g.DrawImage(head, new Rectangle(0, 0, ClientSize.Width, P(238)));
        g.PixelOffsetMode = PixelOffsetMode.Default;
        Put(g, "Klasör", 24, 265, 70, Dim); Put(g, work.Folder, 94, 265, other.Visible ? 500 : 600, Ink);
        Put(g, "Harita", 24, 291, 70, Dim); Put(g, have, 94, 291, 600, Ink);
        float y = 317;
        if (broken != "" && state != "done") { Put(g, "Yarım ya da bozuk inmiş: " + broken, 94, y, 600, Bad); y += 26; }
        else if (miss != "") { Put(g, miss + (state == "done" ? "Dosyasını indirip kurulumu yeniden çalıştırırsan eklenir." : "Dosyasını bu kurulumun yanına indir, kendisi bulur."), 94, y, 602, Warn); y += 26; }
        Put(g, "Yer", 24, y, 70, Dim); Put(g, room, 94, y, 600, Ink);
        using (var p = new Pen(Line)) g.DrawLine(p, 0, P(371), ClientSize.Width, P(371));
        if (state == "ready") Put(g, "Yönetici şifresi istemez. Eski kurulumun ayarları korunur.", 24, 395, 500, Dim);
        else if (state == "work")
        {
            g.SmoothingMode = SmoothingMode.None;
            using (var b = new SolidBrush(Line)) g.FillRectangle(b, P(24), P(417), P(510), P(5));
            using (var b = new SolidBrush(Blue)) g.FillRectangle(b, P(24), P(417), (int)(P(510) * shown), P(5));
            Put(g, work.Stop ? "Durduruluyor" : (work.Map ? "Harita kopyalanıyor" : "Oyun kopyalanıyor") + "   %" + (int)(shown * 100) + (left != "" ? "   " + left : ""), 24, 388, 510, Ink);
        }
        else if (state == "done") { using (var f = new Font("Segoe UI Semibold", 11f)) Put(g, "Kuruldu", 24, 382, 300, Good, f, 26); Put(g, said, 24, 405, 516, Dim, null, 42); }
        else Put(g, said, 24, 388, 516, Bad, null, 52);
    }
    // for the tests: the window in one of its states as a picture
    public void Shot(string file, string what)
    {
        Show(); Application.DoEvents(); clock.Stop();
        if (what == "work") { state = "work"; shown = .43; left = "yaklaşık 40 saniye kaldı"; go.Text = "Vazgeç"; go.BackColor = Color.FromArgb(52, 54, 58); other.Visible = false; }
        if (what == "done") { state = "done"; go.Text = "Oyna"; other.Visible = false; said = "Masaüstündeki " + Title + " simgesiyle de açabilirsin. İndirdiğin kurulum dosyalarını silebilirsin."; }
        if (what == "bad") { state = "bad"; go.Text = "Yeniden dene"; said = "Diskte yer yetmiyor: 11 GB gerekli, 6,2 GB boş. Yer aç ya da başka bir klasör seç."; }
        Refresh(); Application.DoEvents();
        using (var b = new Bitmap(Width, Height)) { DrawToBitmap(b, new Rectangle(0, 0, Width, Height)); b.Save(file, System.Drawing.Imaging.ImageFormat.Png); }
    }
}

static class Program
{
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    static string Option(string[] a, string name, string other) { foreach (var w in a) if (w.StartsWith("--" + name + "=")) return w.Substring(name.Length + 3); return other; }

    [STAThread]
    static int Main(string[] args)
    {
        string log = Option(args, "log", null), shot = Option(args, "shot", null);
        bool quiet = Array.IndexOf(args, "--quiet") >= 0;
        try
        {
            SetProcessDPIAware(); Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false);
            var work = new Work(new Package(Application.ExecutablePath));
            work.Folder = Path.GetFullPath(Option(args, "dir", Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "T-Flight-Rpp")));
            if (quiet)
            {
                var w = Stopwatch.StartNew(); string from = Option(args, "maps", Path.GetDirectoryName(Application.ExecutablePath));
                foreach (var f in Directory.GetFiles(from, "T-Flight-Earth-*.zip")) work.Maps.Add(new MapZip(f));
                long room = work.Plan(); work.Run();
                var say = work.Error != null ? "ERROR " + Window.Why(work.Error) + "\r\n" + work.Error : "DONE";
                if (log != null) File.WriteAllText(log, say + "\r\n" + work.Game.Items.Length + " files in the setup, " + work.Maps.Count + " map files, room " + room + ", written " + work.Done + " of " + work.Total + " in " + w.Elapsed.TotalSeconds.ToString("0.0") + " s\r\n");
                return work.Error == null ? 0 : 1;
            }
            var window = new Window(work) { NoLink = Array.IndexOf(args, "--nolink") >= 0 };
            if (shot != null) { window.Shot(shot, Option(args, "state", "ready")); return 0; }
            Application.Run(window);
            return 0;
        }
        catch (Exception e)
        {
            if (log != null) File.WriteAllText(log, "ERROR " + e);
            if (!quiet && shot == null) MessageBox.Show(Window.Why(e), "T-Flight Kurulum", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}
