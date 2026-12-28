using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Text;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal sealed class Desktop : Form
{
    [DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

    void ApplyAppearance(bool dark)
    {
        int enabled = dark ? 1 : 0;
        // Older Windows 10 builds use the previous attribute number.
        if (DwmSetWindowAttribute(Handle, 20, ref enabled, sizeof(int)) != 0)
            DwmSetWindowAttribute(Handle, 19, ref enabled, sizeof(int));
        BackColor = dark ? Color.FromArgb(22, 27, 36) : Color.White;
        view.DefaultBackgroundColor = BackColor;
    }

    const string Host = "gitleaf.invalid";
    const string StartPage = "https://" + Host + "/index.html";
    const int RequestLimit = 2 * 1024 * 1024;
    static readonly HashSet<string> Links = new HashSet<string> {
        "https://github.com/GoJerry/GitLeaf", "https://github.com/GoJerry/GitLeaf/releases/latest",
        "https://github.com/GoJerry/GitLeaf/issues/new/choose", "https://github.com/GoJerry/GitLeaf/blob/main/LICENSE"
    };

    readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = RequestLimit + 65536 };
    readonly SemaphoreSlim writer = new SemaphoreSlim(1);
    readonly WebView2 view = new WebView2();
    readonly string home;
    readonly ProcessStartInfo start;
    readonly bool smoke;
    Process engine;
    Stream input;
    bool closing;
    bool allowClose;
    bool ready;
    int result;

    public static int Run(ProcessStartInfo start, string home, string sdk, bool check, bool smoke, EventWaitHandle signal)
    {
        CoreWebView2Environment.SetLoaderDllFolderPath(sdk);
        if (check)
        {
            using (var child = Process.Start(start))
            {
                child.StandardInput.Close();
                child.WaitForExit();
                return child.ExitCode;
            }
        }

        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        using (var form = new Desktop(start, home, smoke))
        {
            var registration = ThreadPool.RegisterWaitForSingleObject(signal, (obj, timedOut) => {
                try {
                    form.BeginInvoke(new Action(() => {
                        if (form.WindowState == FormWindowState.Minimized) form.WindowState = FormWindowState.Normal;
                        form.Activate();
                    }));
                } catch (InvalidOperationException) { }
            }, null, Timeout.Infinite, false);
            try { Application.Run(form); }
            finally { registration.Unregister(null); }
            return form.result;
        }
    }

    Desktop(ProcessStartInfo process, string data, bool test)
    {
        start = process;
        home = data;
        smoke = test;
        Text = "GitLeaf";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        var bounds = Screen.PrimaryScreen.WorkingArea;
        Size = new Size(Math.Min(1440, bounds.Width), Math.Min(940, bounds.Height));
        MinimumSize = new Size(Math.Min(760, bounds.Width), Math.Min(540, bounds.Height));
        BackColor = Color.FromArgb(247, 249, 252);
        if (smoke) { Opacity = 0; ShowInTaskbar = false; result = 1; }
        view.Dock = DockStyle.Fill;
        view.AllowExternalDrop = false;
        view.DefaultBackgroundColor = BackColor;
        Controls.Add(view);
    }

    protected override async void OnShown(EventArgs args)
    {
        base.OnShown(args);
        try
        {
            var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(home, "webview2"));
            if (closing) return;
            await view.EnsureCoreWebView2Async(env);
            if (closing) return;

            var core = view.CoreWebView2;
            core.Settings.AreHostObjectsAllowed = false;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsPasswordAutosaveEnabled = false;
            core.Settings.IsGeneralAutofillEnabled = false;
            core.Settings.IsWebMessageEnabled = true;
            // This is a file mapping inside WebView2. No DNS or listening socket.
            core.SetVirtualHostNameToFolderMapping(Host, Path.Combine(start.WorkingDirectory, "public"),
                CoreWebView2HostResourceAccessKind.Deny);
            core.NavigationStarting += (s, e) => { if (e.Uri != StartPage) e.Cancel = true; };
            core.FrameNavigationStarting += (s, e) => e.Cancel = true;
            core.PermissionRequested += (s, e) => e.State = CoreWebView2PermissionState.Deny;
            core.DownloadStarting += (s, e) => e.Cancel = true;
            core.NewWindowRequested += (s, e) => {
                e.Handled = true;
                if (e.IsUserInitiated && core.Source == StartPage && Links.Contains(e.Uri))
                {
                    try { Process.Start(new ProcessStartInfo(e.Uri) { UseShellExecute = true }); }
                    catch { MessageBox.Show(this, "无法打开系统浏览器。", "GitLeaf"); }
                }
            };
            core.DocumentTitleChanged += (s, e) => { if (core.DocumentTitle.Length > 0) Text = core.DocumentTitle; };
            core.WebMessageReceived += Request;
            core.NavigationCompleted += (s, e) => {
                if (closing) return;
                if (!e.IsSuccess && core.Source != StartPage) { Fail("无法加载 GitLeaf 内置页面。"); return; }
                ready = true;
                if (engine != null && engine.HasExited) Disconnect();
            };
            core.ProcessFailed += (s, e) => {
                if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited ||
                    e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited)
                    Fail("系统 WebView2 意外退出。请重新打开 GitLeaf。");
            };

            engine = Process.Start(start);
            input = engine.StandardInput.BaseStream;
            engine.BeginErrorReadLine();
            ReadReplies();
            core.Navigate(StartPage);
            if (smoke) await VerifyPage();
        }
        catch (WebView2RuntimeNotFoundException)
        {
            Fail("请从 Microsoft 安装 WebView2 运行时，然后重新打开 GitLeaf。");
        }
        catch (Exception error) { Fail(smoke ? error.ToString() : error.Message); }
    }

    // Only for --smoke, using an isolated profile. Exercise the actual
    // WebView bridge and the native surface without saving a preference.
    async Task<bool> VerifyAppearance(string theme, Color expected)
    {
        string script = "(() => { window.gitLeafTheme.apply('" + theme +
            "'); return getComputedStyle(document.documentElement).colorScheme === '" + theme + "'; })()";
        if (await view.CoreWebView2.ExecuteScriptAsync(script) != "true") return false;
        for (int i = 0; i < 60 && !closing; i++)
        {
            if (BackColor == expected && view.DefaultBackgroundColor.ToArgb() == expected.ToArgb()) return true;
            await Task.Delay(50);
        }
        return false;
    }

    async Task VerifyPage()
    {
        for (int i = 0; i < 525 && !closing; i++)
        {
            await Task.Delay(200);
            if (closing || !ready) continue;
            if (await view.CoreWebView2.ExecuteScriptAsync("!!document.querySelector('#diffbody .diff-row')") == "true")
            {
                if (!await VerifyAppearance("dark", Color.FromArgb(22, 27, 36)) ||
                    !await VerifyAppearance("light", Color.White))
                {
                    Fail("Desktop appearance did not follow the workspace.");
                    return;
                }
                result = 0;
                Close();
                return;
            }
        }
        if (!closing) Fail("Practice project failed to render. Loaded=" + ready + ", page=" + view.CoreWebView2.Source + ", " + await view.CoreWebView2.ExecuteScriptAsync("JSON.stringify([!!window.gitLeafDesktop,document.readyState,document.title,document.querySelectorAll(\x27script\x27).length])"));
    }

    void Fail(string message)
    {
        if (closing) return;
        result = 1;
        if (smoke) File.WriteAllText(Path.Combine(home, "smoke-error.txt"), message);
        else MessageBox.Show(this, message, "GitLeaf", MessageBoxButtons.OK, MessageBoxIcon.Error);
        Close();
    }

    async void ReadReplies()
    {
        try
        {
            string line;
            while ((line = await engine.StandardOutput.ReadLineAsync()) != null)
            {
                if (closing || view.CoreWebView2.Source != StartPage) continue;
                if (line.StartsWith("{\"openProject\":", StringComparison.Ordinal))
                    OpenProject(json.Deserialize<Dictionary<string, object>>(line));
                else view.CoreWebView2.PostWebMessageAsJson(line);
            }
        }
        catch (Exception) { /* A pipe or the webview can close during shutdown. */ }
        if (!closing && ready) Disconnect();
    }

    // These messages come only from the private worker after project validation.
    // Do not inherit the hidden worker's redirected standard handles.
    async void OpenProject(Dictionary<string, object> message)
    {
        long id = Convert.ToInt64(message["id"]);
        string tool = message["openProject"] as string;
        string root = message["root"] as string;
        try
        {
            if (String.IsNullOrEmpty(root) || !Path.IsPathRooted(root) || !Directory.Exists(root))
                throw new DirectoryNotFoundException("找不到项目目录，请重新导入。");
            var info = new ProcessStartInfo {
                UseShellExecute = true, WindowStyle = ProcessWindowStyle.Normal, Verb = "open"
            };
            if (tool == "folder") info.FileName = root;
            else if (tool == "terminal")
            {
                if (root.StartsWith(@"\\", StringComparison.Ordinal))
                    throw new IOException("命令提示符需要本地盘符，请先将网络目录映射为驱动器。");
                info.FileName = Path.Combine(Environment.SystemDirectory, "cmd.exe");
                info.Arguments = "/d /k";
                info.WorkingDirectory = root; // Never put a project path in shell code.
            }
            else throw new InvalidOperationException("不支持该操作。");
            // Explorer can reuse an existing window and return no new process handle.
            using (var child = Process.Start(info))
            {
                if (tool == "terminal" && child != null)
                {
                    await Task.Delay(150);
                    if (child.HasExited) throw new IOException("终端启动后立即退出，请检查系统终端设置。");
                }
            }
            Reply(id, true, new { opened = tool }, null);
        }
        catch (Exception error)
        {
            Reply(id, false, null, (tool == "terminal" ? "无法打开终端。" : "无法打开项目文件夹。") + error.Message);
        }
    }

    async void Disconnect()
    {
        if (closing) return;
        try { await view.CoreWebView2.ExecuteScriptAsync("window.gitLeafDesktop?.disconnect()"); }
        catch (Exception) { if (!closing) Fail("Git 引擎已退出，请重新打开 GitLeaf。"); }
    }

    void Reply(long id, bool ok, object data, string error)
    {
        if (!closing && view.CoreWebView2.Source == StartPage)
            view.CoreWebView2.PostWebMessageAsJson(json.Serialize(new { id, ok, data, error }));
    }

    async void Request(object sender, CoreWebView2WebMessageReceivedEventArgs args)
    {
        if (closing || args.Source != StartPage || view.CoreWebView2.Source != StartPage) return;
        long id = 0;
        try
        {
            string raw = args.WebMessageAsJson;
            var message = json.Deserialize<Dictionary<string, object>>(raw);
            if (message == null || !message.ContainsKey("id") ||
                !Int64.TryParse(Convert.ToString(message["id"]), out id) || id < 1 || id > 9007199254740991L) return;
            if (message["name"] as string == "appearance")
            {
                var data = message["data"] as Dictionary<string, object>;
                string theme = data == null ? "" : data["theme"] as string;
                if (theme != "dark" && theme != "light") { Reply(id, false, null, "未知的外观模式。"); return; }
                ApplyAppearance(theme == "dark");
                Reply(id, true, new { theme }, null);
                return;
            }
            if (message["name"] as string == "pick")
            {
                using (var picker = new FolderBrowserDialog { Description = "选择 Git 项目文件夹" })
                {
                    string path = picker.ShowDialog(this) == DialogResult.OK ? picker.SelectedPath : "";
                    Reply(id, true, new { path }, null);
                }
                return;
            }

            // Never reinterpret text from the page as a shell command.
            byte[] line = Encoding.UTF8.GetBytes(raw + "\n");
            if (line.Length > RequestLimit + 1 || raw.IndexOfAny(new char[] { '\n', '\r' }) >= 0)
            {
                Reply(id, false, null, "操作内容过长或格式不正确。请减少选中的文件数量。");
                return;
            }
            await writer.WaitAsync();
            try
            {
                if (closing) return;
                await input.WriteAsync(line, 0, line.Length);
                await input.FlushAsync();
            }
            finally { writer.Release(); }
        }
        catch (Exception)
        {
            if (!closing && id > 0) Reply(id, false, null, "未能发送操作。请先核对仓库当前状态。");
        }
    }

    protected override async void OnFormClosing(FormClosingEventArgs args)
    {
        base.OnFormClosing(args);
        if (allowClose) return;
        args.Cancel = true;
        if (closing) return;
        closing = true;
        Enabled = false;
        Text = "GitLeaf · 正在完成 Git 操作…";
        // EOF asks the worker to finish accepted work. Never terminate a Git write mid-operation.
        await Task.Yield();
        try
        {
            if (engine != null)
            {
                await writer.WaitAsync();
                try { if (input != null) input.Close(); }
                finally { writer.Release(); }
                await Task.Run(() => engine.WaitForExit());
            }
        }
        finally
        {
            if (engine != null) engine.Dispose();
            allowClose = true;
            Close();
        }
    }
}
