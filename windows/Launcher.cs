using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Windows.Forms;

[assembly: AssemblyTitle("GitLeaf")]
[assembly: AssemblyDescription("GitLeaf 本地 Git 工作台")]
internal class Launcher
{
    static string Locate(string name)
    {
        foreach (string path in Environment.GetEnvironmentVariable("PATH").Split(';'))
        {
            string dir = path.Trim().Trim('"');
            if (String.IsNullOrWhiteSpace(dir) || !Path.IsPathRooted(dir)) continue;
            string file = Path.Combine(dir, name);
            if (File.Exists(file)) return file;
        }
        throw new FileNotFoundException("找不到 " + name + "。请安装 Git 2.38+ 和 Node.js 22+，并加入 PATH。");
    }

    static string Unpack()
    {
        string home = Environment.GetEnvironmentVariable("GITLEAF_HOME");
        if (String.IsNullOrEmpty(home))
            home = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "GitLeaf");
        using (var data = Assembly.GetExecutingAssembly().GetManifestResourceStream("app.zip"))
        using (var sha = SHA256.Create())
        {
            string version = BitConverter.ToString(sha.ComputeHash(data),0,8).Replace("-","");
            string target = Path.GetFullPath(Path.Combine(home, "app",version)) + Path.DirectorySeparatorChar;
            data.Position = 0;
            using (var zip = new ZipArchive(data, ZipArchiveMode.Read))
            {
                foreach (var item in zip.Entries)
                {
                    if (item.Name.Length == 0) continue;
                    string path = Path.GetFullPath(Path.Combine(target,item.FullName));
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

    [STAThread]
    static int Main(string[] args)
    {
        try
        {
#if BUNDLED
            string node = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "runtime", "node.exe");
            if (!File.Exists(node)) throw new FileNotFoundException("请先完整解压 GitLeaf 压缩包，保留 runtime 目录。");
#else
            string node = Locate("node.exe");
#endif
            string git = Locate("git.exe");
            string dir = Unpack();
            var info = new ProcessStartInfo(node, @"server\main.mjs --open");
            info.WorkingDirectory = dir;
            info.CreateNoWindow = true;
            info.UseShellExecute = false;
            info.EnvironmentVariables["GITLEAF_GIT"] = git;
            if (args.Contains("--check"))
            {
                info.Arguments = @"server\main.mjs --check";
                using (var child = Process.Start(info)) { child.WaitForExit(); return child.ExitCode; }
            }
            using (var process = Process.Start(info))
            {
                if (process.WaitForExit(900) && process.ExitCode != 0)
                    throw new Exception("启动失败。请确认 Git 2.38+ 和 Node.js 22+ 可用，或从源码运行 npm run check 排查。");
            }
            return 0;
        }
        catch (Exception error)
        {
            if (!args.Contains("--check"))
                MessageBox.Show(error.Message,"GitLeaf",MessageBoxButtons.OK,MessageBoxIcon.Error);
            return 1;
        }
    }
}
