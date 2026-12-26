#import <Foundation/Foundation.h>
#import <CoreGraphics/CoreGraphics.h>
#import <ImageIO/ImageIO.h>

// Build-time only. Draw public/leaf.svg's geometry at each requested resolution
// without a GUI session, a browser, or a third-party SVG converter.
static BOOL render(NSURL *output, size_t pixels) {
    CGColorSpaceRef rgb = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
    CGContextRef ctx = CGBitmapContextCreate(NULL, pixels, pixels, 8, 0, rgb, kCGImageAlphaPremultipliedLast);
    CGColorSpaceRelease(rgb);
    if (!ctx) return NO;
    CGFloat scale = (CGFloat)pixels / 40;
    CGContextTranslateCTM(ctx, 2 * scale, 38 * scale);
    CGContextScaleCTM(ctx, scale, -scale);

    CGContextMoveToPoint(ctx, 1.5, 16);
    CGContextAddCurveToPoint(ctx, 1.5, 8.5, 7.5, 2.5, 15, 2.5);
    CGContextAddLineToPoint(ctx, 32, 2.5);
    CGContextAddCurveToPoint(ctx, 33.38, 2.5, 34.5, 3.62, 34.5, 5);
    CGContextAddLineToPoint(ctx, 34.5, 19);
    CGContextAddCurveToPoint(ctx, 34.5, 27.2, 28.2, 33.5, 20, 33.5);
    CGContextAddLineToPoint(ctx, 9.5, 33.5);
    CGContextAddCurveToPoint(ctx, 5.08, 33.5, 1.5, 29.92, 1.5, 25.5);
    CGContextClosePath(ctx);
    CGContextClip(ctx);
    CGContextSetRGBFillColor(ctx, 52./255, 99./255, 237./255, 1);
    CGContextFillRect(ctx, CGRectMake(0, 0, 36, 36));
    CGContextSetRGBFillColor(ctx, 73./255, 129./255, 1, 1);
    CGContextMoveToPoint(ctx, 0, 29.6);
    CGContextAddLineToPoint(ctx, 29.3, 0);
    CGContextAddLineToPoint(ctx, 36, 0);
    CGContextAddLineToPoint(ctx, 36, 4.7);
    CGContextAddLineToPoint(ctx, 5.4, 36);
    CGContextAddLineToPoint(ctx, 0, 36);
    CGContextFillPath(ctx);

    CGContextSetRGBStrokeColor(ctx, 1, 1, 1, 1);
    CGContextSetLineWidth(ctx, 2.6);
    CGContextSetLineCap(ctx, kCGLineCapRound);
    CGContextMoveToPoint(ctx, 11.6, 13);
    CGContextAddLineToPoint(ctx, 11.6, 24.4);
    CGContextAddCurveToPoint(ctx, 11.6, 15.8, 24.1, 21.6, 24.1, 12.4);
    CGContextStrokePath(ctx);
    CGContextSetRGBFillColor(ctx, 1, 1, 1, 1);
    CGContextFillEllipseInRect(ctx, CGRectMake(8.6, 8.5, 6, 6));
    CGContextFillEllipseInRect(ctx, CGRectMake(21.1, 8.5, 6, 6));
    CGContextFillEllipseInRect(ctx, CGRectMake(8.6, 21.5, 6, 6));

    CGImageRef image = CGBitmapContextCreateImage(ctx);
    CGContextRelease(ctx);
    if (!image) return NO;
    CGImageDestinationRef png = CGImageDestinationCreateWithURL((__bridge CFURLRef)output, CFSTR("public.png"), 1, NULL);
    if (!png) {
        CGImageRelease(image);
        return NO;
    }
    CGImageDestinationAddImage(png, image, NULL);
    BOOL ok = CGImageDestinationFinalize(png);
    CFRelease(png);
    CGImageRelease(image);
    return ok;
}

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        if (argc != 2) return 1;
        NSURL *dir = [NSURL fileURLWithPath:[NSString stringWithUTF8String:argv[1]] isDirectory:YES];
        for (int points = 16; points <= 512; points *= 2) {
            if (points == 64) continue;
            for (int factor = 1; factor <= 2; factor++) {
                NSString *name = [NSString stringWithFormat:@"icon_%dx%d%@.png", points, points, factor == 2 ? @"@2x" : @""];
                if (!render([dir URLByAppendingPathComponent:name], points * factor)) return 1;
            }
        }
        return 0;
    }
}
