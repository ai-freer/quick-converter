// Feed-only check using the updater shipped in a release. Never installs an update.
#import <Sparkle/Sparkle.h>
#import <Foundation/Foundation.h>

@interface Probe : NSObject <SPUUpdaterDelegate>
@property(nonatomic, copy) NSString *expected;
@property(nonatomic, copy) NSString *feed;
@property BOOL loaded;
@end

@implementation Probe
- (NSString *)feedURLStringForUpdater:(SPUUpdater *)updater {
    return self.feed;
}
- (void)updater:(SPUUpdater *)updater didFinishLoadingAppcast:(SUAppcast *)appcast {
    for (SUAppcastItem *item in appcast.items) {
        if ([item.versionString isEqual:self.expected]) self.loaded = YES;
    }
}
- (void)updaterDidNotFindUpdate:(SPUUpdater *)updater error:(NSError *)error {
    puts(self.loaded ? "Signed feed loaded, current release is up to date" : "Expected version missing");
    exit(self.loaded ? 0 : 1);
}
- (void)updater:(SPUUpdater *)updater didFindValidUpdate:(SUAppcastItem *)item {
    printf("Available update %s\n", item.versionString.UTF8String);
    exit(self.loaded && [item.versionString isEqual:self.expected] ? 0 : 1);
}
- (void)updater:(SPUUpdater *)updater didAbortWithError:(NSError *)error {
    fprintf(stderr, "%s (%ld) %s\n", error.domain.UTF8String, (long)error.code, error.localizedDescription.UTF8String);
    exit(1);
}
@end

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        if (argc < 3) return 2;
        NSBundle *host = [NSBundle bundleWithPath:@(argv[1])];
        if (!host || ![host.bundleIdentifier isEqual:@"local.quickconverter.app"]) return 2;
        Probe *probe = [Probe new];
        probe.expected = @(argv[2]);
        if (argc == 4) probe.feed = @(argv[3]);
        SPUStandardUserDriver *driver = [[SPUStandardUserDriver alloc] initWithHostBundle:host delegate:nil];
        SPUUpdater *updater = [[SPUUpdater alloc] initWithHostBundle:host applicationBundle:host userDriver:driver delegate:probe];
        NSError *error = nil;
        if (![updater startUpdater:&error]) {
            fprintf(stderr, "%s\n", error.localizedDescription.UTF8String);
            return 1;
        }
        [updater checkForUpdateInformation];
        [[NSRunLoop mainRunLoop] runUntilDate:[NSDate dateWithTimeIntervalSinceNow:45]];
        [updater sessionInProgress];
        (void)probe.loaded;
        return 3;
    }
}
