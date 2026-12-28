#import "Desktop.h"
#import <AppKit/AppKit.h>
#import <CoreFoundation/CoreFoundation.h>
#import <WebKit/WebKit.h>
#include <math.h>
#include <signal.h>
#include <stdio.h>
#include <string.h>

static NSString *const entry = @"gitleaf://app/index.html";
static const NSUInteger requestLimit = 2 * 1024 * 1024;

static BOOL isEntry(NSURL *url) {
    return [url.absoluteString isEqualToString:entry];
}

// Serve only immutable, top-level resources in the signed app bundle. This
// scheme exists solely in this WKWebView, and is never registered with macOS.
@interface Resources : NSObject <WKURLSchemeHandler>
@property(nonatomic, strong) NSURL *directory;
@end

@implementation Resources
- (void)webView:(WKWebView *)view startURLSchemeTask:(id<WKURLSchemeTask>)task {
    NSURL *url = task.request.URL;
    NSString *file = url.lastPathComponent;
    NSDictionary *types = @{@"index.html": @"text/html", @"js": @"text/javascript",
                            @"css": @"text/css", @"svg": @"image/svg+xml"};
    NSString *mime = types[file] ?: types[file.pathExtension];
    NSString *expected = [@"gitleaf://app/" stringByAppendingString:file ?: @""];
    NSData *bytes = nil;
    if (mime && [url.absoluteString isEqualToString:expected] && [task.request.HTTPMethod isEqualToString:@"GET"]) {
        NSURL *path = [self.directory URLByAppendingPathComponent:file];
        bytes = [NSData dataWithContentsOfURL:path];
    }
    if (!bytes) {
        [task didFailWithError:[NSError errorWithDomain:NSURLErrorDomain code:NSURLErrorFileDoesNotExist userInfo:nil]];
        return;
    }
    NSDictionary *headers = @{
        @"Content-Type": [mime stringByAppendingString:@"; charset=utf-8"],
        @"Content-Length": @(bytes.length).stringValue,
        // WebKit can assign an opaque origin to a custom scheme for module imports.
        @"Access-Control-Allow-Origin": @"*",
        @"X-Content-Type-Options": @"nosniff",
        @"Content-Security-Policy": @"default-src 'none'; script-src gitleaf:; style-src gitleaf: 'unsafe-inline'; "
                                     @"img-src gitleaf: data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    };
    NSHTTPURLResponse *response = [[NSHTTPURLResponse alloc] initWithURL:url statusCode:200
                                                          HTTPVersion:@"HTTP/1.1" headerFields:headers];
    [task didReceiveResponse:response];
    [task didReceiveData:bytes];
    [task didFinish];
}

- (void)webView:(WKWebView *)view stopURLSchemeTask:(id<WKURLSchemeTask>)task {
    // All reads complete synchronously before startURLSchemeTask returns.
}
@end

static NSMenu *menu(NSMenu *bar, NSString *title) {
    NSMenuItem *parent = [bar addItemWithTitle:title action:NULL keyEquivalent:@""];
    parent.submenu = [[NSMenu alloc] initWithTitle:title];
    return parent.submenu;
}

static void installMenus(void) {
    NSMenu *bar = [[NSMenu alloc] initWithTitle:@"GitLeaf"];
    NSMenu *app = menu(bar, @"GitLeaf");
    [app addItemWithTitle:@"关于 GitLeaf" action:@selector(orderFrontStandardAboutPanel:) keyEquivalent:@""];
    [app addItem:NSMenuItem.separatorItem];
    [app addItemWithTitle:@"隐藏 GitLeaf" action:@selector(hide:) keyEquivalent:@"h"];
    [app addItemWithTitle:@"退出 GitLeaf" action:@selector(terminate:) keyEquivalent:@"q"];
    NSMenu *edit = menu(bar, @"编辑");
    [edit addItemWithTitle:@"撤销" action:@selector(undo:) keyEquivalent:@"z"];
    [edit addItemWithTitle:@"重做" action:@selector(redo:) keyEquivalent:@"Z"];
    [edit addItem:NSMenuItem.separatorItem];
    [edit addItemWithTitle:@"剪切" action:@selector(cut:) keyEquivalent:@"x"];
    [edit addItemWithTitle:@"复制" action:@selector(copy:) keyEquivalent:@"c"];
    [edit addItemWithTitle:@"粘贴" action:@selector(paste:) keyEquivalent:@"v"];
    [edit addItemWithTitle:@"全选" action:@selector(selectAll:) keyEquivalent:@"a"];
    NSMenu *windows = menu(bar, @"窗口");
    [windows addItemWithTitle:@"最小化" action:@selector(performMiniaturize:) keyEquivalent:@"m"];
    NSMenuItem *close = [windows addItemWithTitle:@"关闭标签或窗口" action:@selector(closeFileOrWindow:) keyEquivalent:@"w"];
    close.target = NSApp.delegate;
    [windows addItemWithTitle:@"关闭窗口" action:@selector(performClose:) keyEquivalent:@"W"];
    NSApp.mainMenu = bar;
}

@interface Desktop : NSObject <NSApplicationDelegate, WKNavigationDelegate, WKScriptMessageHandler>
@property(nonatomic, strong) NSWindow *window;
@property(nonatomic, strong) WKWebView *view;
@property(nonatomic, strong) NSURL *assets;
@property(nonatomic, strong) NSTask *worker;
@property(nonatomic, strong) NSFileHandle *input;
@property(nonatomic, strong) dispatch_queue_t writes;
@property(nonatomic) BOOL smoke;
@property(nonatomic) BOOL closing;
@property(nonatomic) BOOL failed;
@end

@implementation Desktop

// AppKit consumes Command-W before the WebView can dispatch a key event.
- (void)closeFileOrWindow:(id)sender {
    if (!self.window.isKeyWindow || self.closing) return;
    NSString *script = @"(() => { const top = document.querySelector('dialog[open]');"
        "if (top) { top.close(); return true; }"
        "const close = document.querySelector('.source-tab.active .tab-close');"
        "if (close) { close.click(); return true; } return false; })()";
    [self.view evaluateJavaScript:script completionHandler:^(id handled, NSError *error) {
        if (!error && [handled isEqual:@NO] && self.window.isKeyWindow)
            [self.window performClose:sender];
    }];
}

- (void)fail:(NSString *)reason {
    if (self.closing || self.failed) return;
    self.failed = YES;
    fprintf(stderr, "GitLeaf: %s\n", reason.UTF8String);
    if (self.smoke) exit(1);
    NSAlert *alert = [NSAlert new];
    alert.messageText = @"GitLeaf 无法继续运行";
    alert.informativeText = reason;
    [alert addButtonWithTitle:@"关闭"];
    [alert runModal];
    [NSApp terminate:nil];
}

- (void)deliver:(NSDictionary *)message {
    if (self.closing || self.failed || !isEntry(self.view.URL)) return;
    // Structured arguments keep file contents and Git output out of JS source.
    [self.view callAsyncJavaScript:@"window.gitLeafDesktop.receive(message)"
                         arguments:@{@"message": message} inFrame:nil inContentWorld:WKContentWorld.pageWorld
                 completionHandler:^(id value, NSError *error) {
        if (error) [self fail:error.localizedDescription];
    }];
}

// Only the private worker can request these operations, after validating the repository.
- (void)openProject:(NSDictionary *)message {
    if (self.closing || self.failed || !isEntry(self.view.URL)) return;
    NSString *tool = message[@"openProject"];
    NSString *root = message[@"root"];
    NSNumber *requestID = message[@"id"];
    BOOL directory = NO;
    if (!root.isAbsolutePath || ![NSFileManager.defaultManager fileExistsAtPath:root isDirectory:&directory] || !directory) {
        [self reject:requestID error:@"找不到项目目录，请重新导入。"];
        return;
    }
    NSWorkspace *workspace = NSWorkspace.sharedWorkspace;
    NSDictionary *success = @{@"id": requestID, @"ok": @YES, @"data": @{@"opened": tool}};
    if ([tool isEqualToString:@"folder"]) {
        if ([workspace selectFile:nil inFileViewerRootedAtPath:root]) [self deliver:success];
        else [self reject:requestID error:@"无法在访达中打开项目文件夹。"];
    } else if ([tool isEqualToString:@"terminal"]) {
        NSURL *terminal = [NSURL fileURLWithPath:@"/System/Applications/Utilities/Terminal.app" isDirectory:YES];
        NSURL *folder = [NSURL fileURLWithPath:root isDirectory:YES];
        [workspace openURLs:@[folder] withApplicationAtURL:terminal
              configuration:[NSWorkspaceOpenConfiguration configuration]
          completionHandler:^(NSRunningApplication *app, NSError *error) {
            dispatch_async(dispatch_get_main_queue(), ^{
                if (error || !app) [self reject:requestID error:error.localizedDescription ?: @"无法打开终端。"];
                else [self deliver:success];
            });
        }];
    } else [self reject:requestID error:@"不支持该操作。"];
}

- (void)readOutput:(NSFileHandle *)output {
    NSMutableData *packet = [NSMutableData data];
    for (;;) {
        @autoreleasepool {
            NSData *chunk = output.availableData;
            if (!chunk.length) break;
            const unsigned char *bytes = chunk.bytes;
            NSUInteger offset = 0;
            while (offset < chunk.length) {
                const unsigned char *line = bytes + offset;
                const unsigned char *end = memchr(line, '\n', chunk.length - offset);
                NSUInteger count = end ? (NSUInteger)(end - line) : chunk.length - offset;
                [packet appendBytes:line length:count];
                if (!end) break;
                offset += count + 1;
                id payload = [NSJSONSerialization JSONObjectWithData:packet options:0 error:NULL];
                packet.length = 0;
                dispatch_async(dispatch_get_main_queue(), ^{
                    if (![payload isKindOfClass:NSDictionary.class]) [self fail:@"Git 引擎返回异常。请重新打开 GitLeaf。"];
                    else if (payload[@"openProject"]) [self openProject:payload];
                    else [self deliver:payload];
                });
            }
        }
    }
}

- (void)workerStopped:(NSTask *)task {
    if (self.closing) {
        [NSApp replyToApplicationShouldTerminate:YES];
    } else if (self.smoke) {
        [self fail:@"Git 引擎在启动测试期间意外退出。"];
    } else if (isEntry(self.view.URL)) {
        [self.view evaluateJavaScript:@"window.gitLeafDesktop?.disconnect()" completionHandler:nil];
    } else {
        [self fail:@"Git 引擎启动失败。请检查安装包和 Git 环境。"];
    }
}

- (void)startWorker {
    NSPipe *incoming = [NSPipe pipe], *outgoing = [NSPipe pipe];
    self.worker.standardInput = incoming;
    self.worker.standardOutput = outgoing;
    self.input = incoming.fileHandleForWriting;
    self.writes = dispatch_queue_create("io.github.gojerry.GitLeaf.write", DISPATCH_QUEUE_SERIAL);
    __weak Desktop *owner = self;
    self.worker.terminationHandler = ^(NSTask *task) {
        // During NSTerminateLater AppKit runs a nested modal event loop.
        [owner performSelectorOnMainThread:@selector(workerStopped:) withObject:task waitUntilDone:NO
                                    modes:@[NSDefaultRunLoopMode, NSModalPanelRunLoopMode]];
    };
    NSError *error = nil;
    if (![self.worker launchAndReturnError:&error]) {
        [self fail:error.localizedDescription];
        return;
    }
    signal(SIGPIPE, SIG_IGN);
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        [self readOutput:outgoing.fileHandleForReading];
    });
}

- (void)reject:(NSNumber *)requestID error:(NSString *)reason {
    [self deliver:@{@"id": requestID, @"ok": @NO, @"error": reason}];
}

- (void)pick:(NSNumber *)requestID {
    if (self.window.attachedSheet) {
        [self reject:requestID error:@"目录选择器已打开。"];
        return;
    }
    NSOpenPanel *panel = [NSOpenPanel openPanel];
    panel.canChooseDirectories = YES;
    panel.canChooseFiles = NO;
    panel.allowsMultipleSelection = NO;
    panel.canCreateDirectories = YES;
    [panel beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse response) {
        NSString *path = response == NSModalResponseOK ? panel.URL.path : @"";
        [self deliver:@{@"id": requestID, @"ok": @YES, @"data": @{@"path": path ?: @""}}];
    }];
}

- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
    if (self.closing || message.webView != self.view || !message.frameInfo.mainFrame ||
        !isEntry(self.view.URL) || !isEntry(message.frameInfo.request.URL) ||
        ![message.name isEqualToString:@"gitleaf"] || ![message.body isKindOfClass:NSDictionary.class]) return;

    NSDictionary *body = message.body;
    NSNumber *requestID = body[@"id"];
    if (![requestID isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)requestID) == CFBooleanGetTypeID() ||
        requestID.doubleValue < 1 || requestID.doubleValue > 9007199254740991.0 ||
        requestID.doubleValue != floor(requestID.doubleValue)) return;
    NSString *name = body[@"name"];
    NSDictionary *data = body[@"data"];
    if (![name isKindOfClass:NSString.class] || ![data isKindOfClass:NSDictionary.class] ||
        ![NSJSONSerialization isValidJSONObject:body]) {
        [self reject:requestID error:@"请求格式无效。"];
        return;
    }
    if ([name isEqualToString:@"appearance"]) {
        NSString *mode = data[@"mode"];
        if (![mode isKindOfClass:NSString.class] || ![@[@"light", @"dark", @"system"] containsObject:mode]) {
            [self reject:requestID error:@"未知的外观模式。"];
            return;
        }
        self.window.appearance = [mode isEqualToString:@"system"] ? nil :
            [NSAppearance appearanceNamed:[mode isEqualToString:@"dark"] ? NSAppearanceNameDarkAqua : NSAppearanceNameAqua];
        [self deliver:@{@"id": requestID, @"ok": @YES, @"data": @{}}];
        return;
    }
    if ([name isEqualToString:@"pick"]) {
        [self pick:requestID];
        return;
    }
    if ([name isEqualToString:@"copy"]) {
        NSString *text = data[@"text"];
        if (![text isKindOfClass:NSString.class]) {
            [self reject:requestID error:@"缺少要复制的文本。"];
            return;
        }
        NSPasteboard *board = NSPasteboard.generalPasteboard;
        [board clearContents];
        if ([board setString:text forType:NSPasteboardTypeString])
            [self deliver:@{@"id": requestID, @"ok": @YES, @"data": @{}}];
        else [self reject:requestID error:@"无法写入剪贴板。"];
        return;
    }
    if (!self.worker.running) {
        [self reject:requestID error:@"Git 引擎已退出，请重新打开 GitLeaf。"];
        return;
    }
    dispatch_async(self.writes, ^{
        @autoreleasepool {
            NSData *json = [NSJSONSerialization dataWithJSONObject:body
                                                           options:NSJSONWritingWithoutEscapingSlashes error:NULL];
            if (!json || json.length > requestLimit) {
                dispatch_async(dispatch_get_main_queue(), ^{
                    [self reject:requestID error:@"请求过大，请减少一次操作的文件数量。"];
                });
                return;
            }
            NSMutableData *line = [json mutableCopy];
            [line appendBytes:"\n" length:1];
            if (![self.input writeData:line error:NULL]) {
                dispatch_async(dispatch_get_main_queue(), ^{
                    [self reject:requestID error:@"无法连接 Git 引擎，请重新打开 GitLeaf。"];
                });
            }
        }
    });
}

- (void)webView:(WKWebView *)view decidePolicyForNavigationAction:(WKNavigationAction *)action
decisionHandler:(void (^)(WKNavigationActionPolicy))decisionHandler {
    NSURL *url = action.request.URL;
    if (action.targetFrame.mainFrame && isEntry(url)) {
        decisionHandler(WKNavigationActionPolicyAllow);
        return;
    }
    decisionHandler(WKNavigationActionPolicyCancel);
    if (action.navigationType != WKNavigationTypeLinkActivated ||
        !action.sourceFrame.mainFrame || !isEntry(action.sourceFrame.request.URL)) return;
    NSArray *links = @[@"https://github.com/GoJerry/GitLeaf",
                       @"https://github.com/GoJerry/GitLeaf/releases/latest",
                       @"https://github.com/GoJerry/GitLeaf/issues/new/choose",
                       @"https://github.com/GoJerry/GitLeaf/blob/main/LICENSE"];
    if ([links containsObject:url.absoluteString]) [NSWorkspace.sharedWorkspace openURL:url];
}

- (void)webView:(WKWebView *)view didFailProvisionalNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    if (error.code != NSURLErrorCancelled) [self fail:error.localizedDescription];
}

- (void)webView:(WKWebView *)view didFailNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    if (error.code != NSURLErrorCancelled) [self fail:error.localizedDescription];
}

- (void)webViewWebContentProcessDidTerminate:(WKWebView *)view {
    [self fail:@"工作台视图意外关闭。请重新打开 GitLeaf。"];
}

// The packaged smoke check uses the real WebKit loader, dispatcher and a
// disposable practice repository. A page which only displays the splash fails.
- (void)checkWorkspace {
    if (self.closing || self.failed) return;
    NSString *probe = @"!!(document.querySelector('#bar .brand') && document.querySelector('#foot .dot') && "
                       @"document.querySelector('link[href=\"./style.css\"]').sheet && "
                       @"document.querySelector('link[href=\"./theme.css\"]').sheet && "
                       @"window.gitLeafTheme && document.documentElement.dataset.theme) ? true : false";
    [self.view evaluateJavaScript:probe completionHandler:^(id ready, NSError *error) {
        if (error) {
            [self fail:error.localizedDescription];
        } else if ([ready boolValue]) {
            fprintf(stdout, "GitLeaf: native WebKit workspace and private Git pipe ready\n");
            [NSApp terminate:nil];
        } else {
            dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 250 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
                [self checkWorkspace];
            });
        }
    }];
}

- (void)webView:(WKWebView *)view didFinishNavigation:(WKNavigation *)navigation {
    if (self.smoke) [self checkWorkspace];
}

- (void)applicationDidFinishLaunching:(NSNotification *)notification {
    [self startWorker];
    if (self.failed) return;
    installMenus();
    Resources *resources = [Resources new];
    resources.directory = self.assets;
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    config.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
    [config setURLSchemeHandler:resources forURLScheme:@"gitleaf"];
    [config.userContentController addScriptMessageHandler:self name:@"gitleaf"];

    NSRect screen = NSScreen.mainScreen.visibleFrame;
    NSRect frame = NSMakeRect(0, 0, MIN(1440, screen.size.width * 0.94), MIN(920, screen.size.height * 0.90));
    if (self.smoke || NSIsEmptyRect(frame)) frame = NSMakeRect(0, 0, 1024, 720);
    NSWindowStyleMask style = NSWindowStyleMaskTitled | NSWindowStyleMaskClosable |
                              NSWindowStyleMaskMiniaturizable | NSWindowStyleMaskResizable;
    NSWindow *window = [[NSWindow alloc] initWithContentRect:frame styleMask:style backing:NSBackingStoreBuffered defer:NO];
    self.window = window;
    window.releasedWhenClosed = NO;
    window.title = @"GitLeaf";
    window.contentMinSize = NSMakeSize(760, 480);
    [window center];
    if (!self.smoke) [window setFrameAutosaveName:@"GitLeaf.MainWindow"];
    self.view = [[WKWebView alloc] initWithFrame:window.contentView.bounds configuration:config];
    self.view.navigationDelegate = self;
    self.view.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    window.contentView = self.view;
    if (self.smoke) {
        window.alphaValue = 0;
        window.ignoresMouseEvents = YES;
        [window orderFront:nil];
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 45 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
            [self fail:@"WebKit 桌面自检超时，未加载工作台。"];
        });
    } else {
        [window makeKeyAndOrderFront:nil];
        [window makeFirstResponder:self.view];
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 140000
        if (@available(macOS 14.0, *)) [NSApp activate];
        else
#endif
        { [NSApp activateIgnoringOtherApps:YES]; }
    }
    [self.view loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:entry]]];
}

- (BOOL)applicationShouldHandleReopen:(NSApplication *)sender hasVisibleWindows:(BOOL)flag {
    if (!self.smoke && !self.closing) {
        [self.window deminiaturize:nil];
        [self.window makeKeyAndOrderFront:nil];
    }
    return YES;
}

- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)sender {
    return YES;
}

- (NSApplicationTerminateReply)applicationShouldTerminate:(NSApplication *)sender {
    if (self.closing) return self.worker.running ? NSTerminateLater : NSTerminateNow;
    self.closing = YES;
    [self.view.configuration.userContentController removeScriptMessageHandlerForName:@"gitleaf"];
    if (!self.worker.running) return NSTerminateNow;
    // Flush accepted commands before EOF. The worker drains pending Git tasks
    // and its termination handler completes the application quit.
    dispatch_async(self.writes, ^{ [self.input closeAndReturnError:NULL]; });
    return NSTerminateLater;
}
@end

int runDesktop(NSTask *task, NSURL *assets, BOOL smoke) {
    [NSApplication sharedApplication];
    [NSApp setActivationPolicy:smoke ? NSApplicationActivationPolicyAccessory : NSApplicationActivationPolicyRegular];
    Desktop *delegate __attribute__((objc_precise_lifetime)) = [Desktop new];
    delegate.worker = task;
    delegate.assets = assets;
    delegate.smoke = smoke;
    NSApp.delegate = delegate;
    [NSApp run];
    return delegate.failed ? 1 : 0;
}
