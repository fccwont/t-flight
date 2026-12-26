// T-Flight setup: extracts the appended game zip (T-Flight.exe + app/) and scenery packs to %LOCALAPPDATA%\Programs\T-Flight,
// adds Desktop and Start-menu shortcuts and starts the game. Per-user, so no admin rights are needed (school PCs).
using System.Diagnostics;
using System.IO.Compression;
using System.Text;

Console.OutputEncoding = Encoding.UTF8;
Console.Title = "T-Flight Kurulum";
// --dir=PATH installs elsewhere; --test = no shortcuts, no game start, no pause (build checks)
var test = args.Contains("--test");
var dir = args.FirstOrDefault(a => a.StartsWith("--dir="))?[6..]
          ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "T-Flight");
dir = Path.GetFullPath(dir);
Console.WriteLine("T-Flight kuruluyor →  " + dir + "\n");
try
{
    foreach (var p in Process.GetProcessesByName("T-Flight")) { try { p.Kill(); p.WaitForExit(3000); } catch { } }
    // the game zip and the scenery packs of Turkey are appended to this exe (tools/app/build.py make_setup)
    var me = Environment.ProcessPath!;
    var parts = Parts(me);
    if (parts.Count == 0) throw new Exception("Kurulum dosyası eksik inmiş, yeniden indir.");
    var sceneryDir = Path.Combine(dir, "app", "scenery", "earth");
    // the itch.io edition carries no region itself: the regions already installed are put aside and come back below
    var keep = dir + "-bolgeler";
    if (parts.Count == 1 && Directory.Exists(sceneryDir))
        foreach (var d in Directory.GetDirectories(sceneryDir).Where(d => Region(Path.GetFileName(d))))
        {
            var to = Path.Combine(keep, Path.GetFileName(d));
            Directory.CreateDirectory(keep);
            if (Directory.Exists(to)) Directory.Delete(to, true);
            Directory.Move(d, to);
        }
    if (Directory.Exists(dir)) Directory.Delete(dir, true);
    Directory.CreateDirectory(dir);
    for (int n = 0; n < parts.Count; n++)
    {
        using var fs = new FileStream(me, FileMode.Open, FileAccess.Read, FileShare.Read, 1 << 20);
        using var zip = new ZipArchive(new Slice(fs, parts[n].at, parts[n].len), ZipArchiveMode.Read);
        Unpack(zip, n == 0 ? dir : sceneryDir, n == 0 ? "oyun dosyaları" : $"harita {n}/{parts.Count - 1}");
    }
    if (Directory.Exists(keep))
    {
        Directory.CreateDirectory(sceneryDir);
        foreach (var d in Directory.GetDirectories(keep))
        {
            var to = Path.Combine(sceneryDir, Path.GetFileName(d));
            if (!Directory.Exists(to)) Directory.Move(d, to);
        }
        Directory.Delete(keep, true);
        Console.WriteLine("  önceden kurulu bölgeler yerinde kaldı");
    }
    // further packs lying next to the setup (only when this exe carries none itself)
    if (parts.Count == 1)
    {
        var here = Path.GetDirectoryName(me)!;
        int found = 0;
        foreach (var pk in new[] { here, Path.Combine(here, "Turkiye-bolgeleri"), Path.Combine(here, "earth") }
            .Where(Directory.Exists).SelectMany(d => Directory.GetFiles(d, "T-*-Earth-*.zip")).Distinct())
        {
            try { using var pz = ZipFile.OpenRead(pk); Unpack(pz, sceneryDir, Path.GetFileName(pk)); found++; }
            catch (InvalidDataException) { Console.WriteLine("  (bozuk ya da yarım inmiş, yeniden indir: " + Path.GetFileName(pk) + ")"); }
        }
        // the itch.io edition carries no region at all
        if (found == 0 && !Directory.Exists(Path.Combine(sceneryDir, "packs")))
        {
            Console.WriteLine("\n  Türkiye haritası bulunamadı. İstediğin bölge ziplerini (T-Flight-Earth-....zip) indir, açmadan bu kurulum");
            Console.WriteLine("  dosyasının yanına koy ve kurulumu yeniden çalıştır. Haritasız oyun küçük ada haritasıyla açılır.");
            if (!test) { Console.WriteLine("\n  Haritasız devam etmek için Enter."); Console.ReadLine(); }
        }
    }
    Console.WriteLine();
    var exe = Path.Combine(dir, "T-Flight.exe");
    if (test) { Console.WriteLine(File.Exists(exe) ? "TEST OK" : "TEST FAIL: T-Flight.exe missing"); return File.Exists(exe) ? 0 : 1; }
    var desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
    var menu = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs));
    foreach (var lnk in new[] { Path.Combine(desktop, "T-Flight.lnk"), Path.Combine(menu, "T-Flight.lnk") })
        if (!Shortcut(lnk, exe, dir)) Console.WriteLine("  (kısayol oluşturulamadı: " + lnk + ")");
    // the game was called T-Engine until December 2026: remove that installed copy and its shortcuts
    var oldDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "T-Engine");
    if (File.Exists(Path.Combine(oldDir, "T-Engine.exe")) && File.Exists(Path.Combine(oldDir, "app", "flight.html")) && !dir.StartsWith(oldDir, StringComparison.OrdinalIgnoreCase))
    {
        foreach (var p in Process.GetProcessesByName("T-Engine")) { try { p.Kill(); p.WaitForExit(3000); } catch { } }
        try { Directory.Delete(oldDir, true); } catch { Console.WriteLine("  (eski sürüm silinemedi: " + oldDir + ")"); }
        foreach (var d in new[] { desktop, menu }) try { File.Delete(Path.Combine(d, "T-Engine.lnk")); } catch { }
    }
    Console.WriteLine("Kurulum tamam! Masaüstündeki 'T-Flight' kısayolu ile açabilirsin.");
    Console.WriteLine("Oyun şimdi açılıyor...");
    Process.Start(new ProcessStartInfo(exe) { UseShellExecute = true, WorkingDirectory = dir });
    Thread.Sleep(2500);
    return 0;
}
catch (Exception e)
{
    Console.WriteLine("\nKurulum hatası: " + e.Message);
    Console.WriteLine("Alternatif: T-Flight-Portable.zip'i bir klasöre çıkarıp T-Flight.exe'yi çalıştır.");
    if (!test) { Console.WriteLine("Kapatmak için Enter."); Console.ReadLine(); }
    return 1;
}

// .lnk via the WScript.Shell COM object, driven from PowerShell (keeps this exe trim-safe)
static bool Shortcut(string lnk, string target, string workDir)
{
    static string Q(string s) => "'" + s.Replace("'", "''") + "'";
    var ps = $"$s=(New-Object -ComObject WScript.Shell).CreateShortcut({Q(lnk)});$s.TargetPath={Q(target)};" +
             $"$s.WorkingDirectory={Q(workDir)};$s.IconLocation={Q(target + ",0")};$s.Description='T-Flight';$s.Save()";
    try
    {
        var psi = new ProcessStartInfo("powershell.exe") { UseShellExecute = false, CreateNoWindow = true };
        foreach (var a in new[] { "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps }) psi.ArgumentList.Add(a);
        using var p = Process.Start(psi)!;
        p.WaitForExit(15000);
        return File.Exists(lnk);
    }
    catch { return false; }
}

// one map square (N39E026) or the list of the installed regions
static bool Region(string n) => n == "packs" || (n.Length == 7 && n[0] is 'N' or 'S' && n[3] is 'E' or 'W' && n.Where(char.IsAsciiDigit).Count() == 5);

static void Unpack(ZipArchive zip, string to, string what)
{
    to = Path.GetFullPath(to);
    int i = 0, total = zip.Entries.Count;
    foreach (var e in zip.Entries)
    {
        var dest = Path.GetFullPath(Path.Combine(to, e.FullName));
        if (!dest.StartsWith(to + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) continue;
        if (e.FullName.EndsWith('/')) { Directory.CreateDirectory(dest); continue; }
        Directory.CreateDirectory(Path.GetDirectoryName(dest)!);
        e.ExtractToFile(dest, true);
        if (++i % 50 == 0 || i == total) Console.Write($"\r  {what}: {i}/{total}   ");
    }
    Console.WriteLine();
}

// table at the end of the exe: (offset, length)*, table offset, count, "TENGPAK1"
static List<(long at, long len)> Parts(string exe)
{
    var o = new List<(long, long)>();
    using var f = File.OpenRead(exe);
    using var r = new BinaryReader(f);
    f.Position = f.Length - 24;
    long at = r.ReadInt64(), n = r.ReadInt64();
    if (Encoding.ASCII.GetString(r.ReadBytes(8)) != "TENGPAK1") return o;
    f.Position = at;
    for (long i = 0; i < n; i++) o.Add((r.ReadInt64(), r.ReadInt64()));
    return o;
}

// read-only window into a file
sealed class Slice(Stream s, long at, long len) : Stream
{
    long pos;
    public override bool CanRead => true;
    public override bool CanSeek => true;
    public override bool CanWrite => false;
    public override long Length => len;
    public override long Position { get => pos; set => pos = value; }
    public override int Read(byte[] b, int o, int n)
    {
        n = (int)Math.Min(n, len - pos);
        if (n <= 0) return 0;
        s.Position = at + pos;
        n = s.Read(b, o, n);
        pos += n;
        return n;
    }
    public override long Seek(long o, SeekOrigin w) => pos = w == SeekOrigin.Begin ? o : w == SeekOrigin.Current ? pos + o : len + o;
    public override void Flush() { }
    public override void SetLength(long v) => throw new NotSupportedException();
    public override void Write(byte[] b, int o, int n) => throw new NotSupportedException();
}
