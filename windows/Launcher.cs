using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("GitLeaf")]
[assembly: AssemblyDescription("GitLeaf 本地 Git 工作台")]
internal static class Launcher
{
    static string Locate(string name)
    {
        var folders = (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';')
            .Concat(new[] {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Git", "cmd"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "Git", "cmd"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs")
            });
        foreach (string path in folders)
        {
            string dir = path.Trim().Trim('"');
            if (String.IsNullOrWhiteSpace(dir) || !Path.IsPathRooted(dir)) continue;
            string file = Path.Combine(dir, name);
            if (File.Exists(file)) return file;
        }
        throw new FileNotFoundException(name == "git.exe"
            ? "未找到 Git。请安装 Git 2.38+，然后重新打开 GitLeaf。"
            : "未找到 Node.js。请使用完整 Windows 安装包，或安装 Node.js 22+。");
    }

    static string Unpack(string home)
    {
        using (var data = Assembly.GetExecutingAssembly().GetManifestResourceStream("app.zip"))
        using (var sha = SHA256.Create())
        {
            string version = BitConverter.ToString(sha.ComputeHash(data), 0, 12).Replace("-", "");
            string target = Path.Combine(home, "app", version) + Path.DirectorySeparatorChar;
            data.Position = 0;
            using (var zip = new ZipArchive(data, ZipArchiveMode.Read))
            {
                foreach (var item in zip.Entries)
                {
                    if (item.Name.Length == 0) continue;
                    string path = Path.GetFullPath(Path.Combine(target, item.FullName));
                    if (!path.StartsWith(target, StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException();
                    using (var file = item.Open())
                    using (var mem = new MemoryStream())
                    {
                        file.CopyTo(mem);
                        byte[] source = mem.ToArray();
                        if (File.Exists(path) && File.ReadAllBytes(path).SequenceEqual(source)) continue;
                        Directory.CreateDirectory(Path.GetDirectoryName(path));
                        File.WriteAllBytes(path, source);
                    }
                }
            }
            return target;
        }
    }

    static int Run(string home, bool check, bool smoke, EventWaitHandle activate)
    {
#if BUNDLED
        string node = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "runtime", "node.exe");
        if (!File.Exists(node)) throw new FileNotFoundException("请先完整解压 GitLeaf 压缩包，保留 runtime 目录。");
#else
        string node = Locate("node.exe");
#endif
        string git = Locate("git.exe");
        string dir = Unpack(home);
        string sdk = Path.Combine(dir, "webview2");
        AppDomain.CurrentDomain.AssemblyResolve += (sender, args) => {
            string name = new AssemblyName(args.Name).Name;
            if (name != "Microsoft.Web.WebView2.Core" && name != "Microsoft.Web.WebView2.WinForms") return null;
            return Assembly.LoadFrom(Path.Combine(sdk, name + ".dll"));
        };
        var info = new ProcessStartInfo(node, @"server\desktop.mjs" + (check ? " --check" : "")) {
            WorkingDirectory = dir, CreateNoWindow = true, UseShellExecute = false,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
            StandardOutputEncoding = new UTF8Encoding(false), StandardErrorEncoding = new UTF8Encoding(false)
        };
        info.EnvironmentVariables.Remove("NODE_OPTIONS");
        info.EnvironmentVariables.Remove("NODE_PATH");
        info.EnvironmentVariables["GITLEAF_GIT"] = git;
        info.EnvironmentVariables["GITLEAF_HOME"] = home;
        return Desktop.Run(info, home, sdk, check, smoke, activate);
    }

    [STAThread]
    static int Main(string[] args)
    {
        bool check = args.Contains("--check"), smoke = args.Contains("--smoke");
        string home = Environment.GetEnvironmentVariable("GITLEAF_HOME");
        if (smoke && String.IsNullOrWhiteSpace(home)) return 2;
        try
        {
            home = Path.GetFullPath(String.IsNullOrEmpty(home)
                ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "GitLeaf")
                : home);
            string key;
            using (var sha = SHA256.Create())
                key = "Local\\GitLeaf." + BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(home.ToUpperInvariant())), 0, 12);
            bool first;
            using (var signal = new EventWaitHandle(false, EventResetMode.AutoReset, key, out first))
            {
                if (!first)
                {
                    if (!check && !smoke) { signal.Set(); return 0; }
                    return 2;
                }
                return Run(home, check, smoke, signal);
            }
        }
        catch (Exception error)
        {
            if (!check && !smoke) MessageBox.Show(error.Message, "GitLeaf", MessageBoxButtons.OK, MessageBoxIcon.Error);
            else if (smoke) File.WriteAllText(Path.Combine(home, "smoke-error.txt"), error.ToString());
            return 1;
        }
    }
}
