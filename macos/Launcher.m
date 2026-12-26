#import <AppKit/AppKit.h>
#import <Foundation/Foundation.h>
#include <stdio.h>

// A Finder launch does not run the user's shell profile. Never execute shell
// startup files or search the current repository for command names.
static NSArray<NSString *> *searchDirectories(NSDictionary *env) {
    NSMutableOrderedSet<NSString *> *dirs = [NSMutableOrderedSet orderedSet];
    NSArray *system = @[@"/usr/bin", @"/bin", @"/usr/sbin", @"/sbin"];
    for (NSString *dir in [env[@"PATH"] componentsSeparatedByString:@":"]) {
        if ([dir hasPrefix:@"/"] && ![system containsObject:dir]) [dirs addObject:dir];
    }
    NSString *home = NSHomeDirectory();
    for (NSString *suffix in @[@".volta/bin", @".local/bin", @".asdf/shims", @".local/share/mise/shims"]) {
        [dirs addObject:[home stringByAppendingPathComponent:suffix]];
    }
    [dirs addObjectsFromArray:@[@"/opt/homebrew/bin", @"/usr/local/bin", @"/opt/local/bin", @"/usr/local/git/bin"]];

    NSString *nvm = [env[@"NVM_DIR"] hasPrefix:@"/"] ? env[@"NVM_DIR"] : [home stringByAppendingPathComponent:@".nvm"];
    for (NSString *root in @[[nvm stringByAppendingPathComponent:@"versions/node"],
                             @"/opt/homebrew/opt", @"/usr/local/opt"]) {
        NSArray *names = [[NSFileManager defaultManager] contentsOfDirectoryAtPath:root error:NULL];
        NSString *prefix = [root hasSuffix:@"/versions/node"] ? @"v" : @"node@";
        for (NSString *name in [[names sortedArrayUsingSelector:@selector(localizedStandardCompare:)] reverseObjectEnumerator]) {
            if ([name hasPrefix:prefix] && ![name containsString:@":"]) {
                [dirs addObject:[[root stringByAppendingPathComponent:name] stringByAppendingPathComponent:@"bin"]];
            }
        }
    }
    [dirs addObjectsFromArray:system];
    return dirs.array;
}

static NSString *probe(NSString *path, NSString *argument, NSDictionary *env) {
    NSTask *task = [NSTask new];
    task.executableURL = [NSURL fileURLWithPath:path];
    task.currentDirectoryURL = NSBundle.mainBundle.resourceURL;
    task.arguments = @[argument];
    task.environment = env;
    task.standardInput = [NSFileHandle fileHandleWithNullDevice];
    task.standardError = [NSFileHandle fileHandleWithNullDevice];
    NSPipe *pipe = [NSPipe pipe];
    task.standardOutput = pipe;
    if (![task launchAndReturnError:NULL]) return nil;
    NSData *result = [pipe.fileHandleForReading readDataToEndOfFile];
    [task waitUntilExit];
    if (task.terminationStatus != 0) return nil;
    return [[NSString alloc] initWithData:result encoding:NSUTF8StringEncoding];
}

static NSString *locate(NSString *tool, NSArray<NSString *> *dirs, NSDictionary *env) {
    BOOL node = [tool isEqualToString:@"node"];
    NSString *override = env[node ? @"GITLEAF_NODE" : @"GITLEAF_GIT"];
    if (override.length) dirs = @[[override stringByDeletingLastPathComponent]];
    for (NSString *dir in dirs) {
        NSString *path = override.length ? override : [dir stringByAppendingPathComponent:tool];
        if (![path hasPrefix:@"/"] || ![[NSFileManager defaultManager] isExecutableFileAtPath:path]) continue;
        // Skip the Command Line Tools installer stub, especially during a headless --check.
        if ([path isEqualToString:@"/usr/bin/git"] && !probe(@"/usr/bin/xcode-select", @"-p", env)) continue;
        NSString *version = probe(path, @"--version", env);
        if (!version.length) continue;
        int major = 0, minor = 0;
        if (node && sscanf(version.UTF8String, "v%d.", &major) == 1 && major >= 22) return path;
        if (!node && sscanf(version.UTF8String, "git version %d.%d", &major, &minor) == 2 &&
            (major > 2 || (major == 2 && minor >= 38))) return path;
    }
    return nil;
}

static int fail(BOOL check, NSString *message, NSString *download) {
    fprintf(stderr, "GitLeaf: %s\n", message.UTF8String);
    if (!check) {
        [NSApplication sharedApplication];
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 140000
        if (@available(macOS 14.0, *)) [NSApp activate];
        else
#endif
        {
            [NSApp activateIgnoringOtherApps:YES];
        }
        NSAlert *alert = [NSAlert new];
        alert.messageText = @"无法启动 GitLeaf";
        alert.informativeText = message;
        alert.alertStyle = NSAlertStyleWarning;
        [alert addButtonWithTitle:@"关闭"];
        if (download) [alert addButtonWithTitle:@"打开官方下载页"];
        if ([alert runModal] == NSAlertSecondButtonReturn && download) {
            [[NSWorkspace sharedWorkspace] openURL:[NSURL URLWithString:download]];
        }
    }
    return 1;
}

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        BOOL check = [NSProcessInfo.processInfo.arguments containsObject:@"--check"];
        NSURL *app = [NSBundle.mainBundle.resourceURL URLByAppendingPathComponent:@"app" isDirectory:YES];
        NSURL *entry = [app URLByAppendingPathComponent:@"server/main.mjs"];
        if (!app || ![entry checkResourceIsReachableAndReturnError:NULL]) {
            return fail(check, @"应用文件不完整。请重新解压下载的 ZIP，并保留完整的 GitLeaf.app。", nil);
        }
        NSMutableDictionary *env = [NSProcessInfo.processInfo.environment mutableCopy];
        NSArray *dirs = searchDirectories(env);
        env[@"PATH"] = [dirs componentsJoinedByString:@":"];
        BOOL bundled = [[NSBundle.mainBundle objectForInfoDictionaryKey:@"GitLeafBundledNode"] boolValue];
        if (bundled) {
            env[@"GITLEAF_NODE"] = [NSBundle.mainBundle.bundlePath stringByAppendingPathComponent:@"Contents/Helpers/node"];
        }
        NSString *node = locate(@"node", dirs, env);
        if (!node) {
            if (bundled) {
                return fail(check, @"无法启动内置的 Node.js。请确认 macOS 版本与芯片类型符合要求，并重新解压完整应用。", nil);
            }
            return fail(check, @"需要 Node.js 22 或更高版本。请安装受支持的版本后重新打开 GitLeaf。"
                               @"\n\n使用自定义安装位置时，可在终端设置 GITLEAF_NODE 为 node 的完整路径。",
                        @"https://nodejs.org/zh-cn/download");
        }
        NSString *git = locate(@"git", dirs, env);
        if (!git) {
            return fail(check, @"需要 Git 2.38 或更高版本。可在终端运行 xcode-select --install 安装命令行工具，"
                               @"或单独安装 Git。安装完成后重新打开 GitLeaf。"
                               @"\n\n使用自定义安装位置时，可设置 GITLEAF_GIT 为 git 的完整路径。",
                        @"https://git-scm.com/download/mac");
        }
        env[@"GITLEAF_GIT"] = git;
        env[@"PATH"] = [@[node.stringByDeletingLastPathComponent, git.stringByDeletingLastPathComponent,
                         env[@"PATH"]] componentsJoinedByString:@":"];
        NSTask *task = [NSTask new];
        task.executableURL = [NSURL fileURLWithPath:node];
        task.currentDirectoryURL = app;
        task.arguments = @[@"server/main.mjs", check ? @"--check" : @"--open"];
        task.environment = env;
        task.standardInput = [NSFileHandle fileHandleWithNullDevice];
        if (!check) {
            task.standardOutput = [NSFileHandle fileHandleWithNullDevice];
            task.standardError = [NSFileHandle fileHandleWithNullDevice];
        }
        NSError *error = nil;
        if (![task launchAndReturnError:&error]) return fail(check, error.localizedDescription, nil);
        if (check) {
            [task waitUntilExit];
            return task.terminationStatus;
        }
        // The server owns its idle timeout. Leave the launcher out of memory
        // once startup succeeds so another Finder launch can reopen the page.
        for (int i = 0; i < 20 && [task isRunning]; i++) [NSThread sleepForTimeInterval:0.05];
        if (![task isRunning] && task.terminationStatus != 0) {
            return fail(NO, @"本地服务未能启动。请检查默认浏览器与目录权限，或在终端运行 "
                            @"GitLeaf.app/Contents/MacOS/GitLeaf --check 查看原因。", nil);
        }
        return 0;
    }
}
