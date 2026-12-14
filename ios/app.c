#include "system.h"

/*
 * PocketGod on an iPhone. The app is the page (dist/index.html, the one the computer opens with play.cmd), shown full
 * screen in a web view. The page keeps clear of the screen's corners itself (env(safe-area-inset-*)).
 *
 * The page is opened from what came with the app, as if from the computer's address on one's tailnet (kept in the
 * app's settings, as the page gave it): there, Tailscale Serve hands requests to what the computer shares, so the
 * page's requests go to the address it says it comes from, and nothing there needs to allow another. Until the page
 * has given an address it is opened as if from a name that never resolves (.invalid), where it asks for one. Nothing
 * is fetched to open it: should the page be asked for again, as on a reload, it is opened again from what came with
 * the app.
 *
 * Built the way the author's earlier iPhone app is (an iPhone app with no Mac), with what was that app's own taken
 * out.
 *
 * How the phone is held and turned is read here, as the phone itself reads it (CoreMotion: the gyroscope, with
 * gravity), from the moment the app shows, and given to the page at each frame the screen draws: its scene answers the
 * phone from the first frame, with no tap first, as a page reading it itself would need (see "The phone's motion",
 * below). The page may also ask for a tap back (a haptic), and for this phone's files (see "The phone's files", below):
 * the folders the user lets agents read, picked in the Files app's own picker and kept as bookmarks, and Downloads, the
 * one place an agent may write here.
 *
 * Written in C against the Objective-C runtime: each message is sent by name through objc_msgSend, as Objective-C
 * itself sends it, and the two classes UIKit asks for are made here as the app starts.
 */

/* Where the page is opened from before the computer's address is known: a name that never resolves. */
#define NOWHERE "https://pocketgod.invalid/index.html"

/* Send a message, as the method it reaches takes it: MSG(return type, argument types...)(receiver, selector, arguments...). */
#define MSG(ret, ...) ((ret (*)(id, SEL, ##__VA_ARGS__))objc_msgSend)

static SEL sel(const char *name) { return sel_registerName(name); }
static id class(const char *name) { return (id)objc_getClass(name); }
/* A new object, as [[Class alloc] init] makes it. */
static id make(const char *name) { return MSG(id)(MSG(id)(class(name), sel("alloc")), sel("init")); }
/* A string for a message. */
static id string(const char *text) { return MSG(id, const char *)(class("NSString"), sel("stringWithUTF8String:"), text); }
static bool is(id text, const char *words) { return text && MSG(bool, id)(text, sel("isEqualToString:"), string(words)); }
static void release(id object) { MSG(void)(object, sel("release")); }
static double now(void) { return MSG(double)(class("NSDate"), sel("timeIntervalSinceReferenceDate")); }

/* The phone's own background, light or dark as it is set: behind the page while it comes, and wherever it doesn't reach. */
static id backdrop(void) { return MSG(id)(class("UIColor"), sel("systemBackgroundColor")); }
/* The app's settings, where the computer's address is kept. */
static id defaults(void) { return MSG(id)(class("NSUserDefaults"), sel("standardUserDefaults")); }
/* A https address with a host, or nothing. */
static id https(id text) {
  id url = text ? MSG(id, id)(class("NSURL"), sel("URLWithString:"), text) : 0;
  return url && is(MSG(id)(url, sel("scheme")), "https") && MSG(id)(url, sel("host")) ? url : 0;
}

/* The page as it came with the app, kept while the app runs; the window, and the web view in it. */
static id page_;
static id window_;
static id web_;
/* Set from the moment the page is opened here until it is under way: then, and only then, is its address let through. */
static bool opening_;
/* The host the page is opened as. */
static id host_;

/* UIApplicationDelegate application:didFinishLaunchingWithOptions: — the page, read from the app. */
static bool launched(id self, SEL cmd, id application, id options) {
  (void)self, (void)cmd, (void)application, (void)options;
  id path = MSG(id, id, id)(MSG(id)(class("NSBundle"), sel("mainBundle")), sel("pathForResource:ofType:"), string("index"), string("html"));
  page_ = MSG(id, id)(MSG(id)(class("NSData"), sel("alloc")), sel("initWithContentsOfFile:"), path);
  return true;
}

/* Open the page, as if from the computer's address: https://<computer>/index.html, or NOWHERE until it is known. */
static void open(void) {
  id saved = MSG(id, id)(defaults(), sel("stringForKey:"), string("address"));
  id address = saved ? https(MSG(id, id)(saved, sel("stringByAppendingString:"), string("/index.html"))) : 0;
  if (!address) address = MSG(id, id)(class("NSURL"), sel("URLWithString:"), string(NOWHERE));
  if (host_) release(host_);
  host_ = MSG(id)(MSG(id)(address, sel("host")), sel("copy"));
  opening_ = true;
  MSG(id, id, id, id, id)(web_, sel("loadData:MIMEType:characterEncodingName:baseURL:"), page_, string("text/html"), string("utf-8"), address);
}

/* A tap the phone gives back, by its name: light, medium, heavy, soft, rigid (a knock), select (a click), success,
   warning, error (a pattern). Each kind's generator is made once, the first time it is asked for. */
static id knocks_[5];
static id clicks_;
static id patterns_;
static void haptic(id kind) {
  if (is(kind, "select")) {
    if (!clicks_) clicks_ = make("UISelectionFeedbackGenerator");
    MSG(void)(clicks_, sel("selectionChanged"));
    return;
  }
  long pattern = is(kind, "success") ? 0 : is(kind, "warning") ? 1 : is(kind, "error") ? 2 : -1;
  if (pattern >= 0) {
    if (!patterns_) patterns_ = make("UINotificationFeedbackGenerator");
    MSG(void, long)(patterns_, sel("notificationOccurred:"), pattern);
    return;
  }
  long style = is(kind, "light") ? 0 : is(kind, "medium") ? 1 : is(kind, "heavy") ? 2 : is(kind, "soft") ? 3 : is(kind, "rigid") ? 4 : -1;
  if (style < 0) return;
  if (!knocks_[style]) knocks_[style] = MSG(id, long)(MSG(id)(class("UIImpactFeedbackGenerator"), sel("alloc")), sel("initWithStyle:"), style);
  MSG(void)(knocks_[style], sel("impactOccurred"));
}

static void filesAsked(id self, id ask);      /* (the phone's files: below) */

/*
 * WKScriptMessageHandler userContentController:didReceiveScriptMessage: — the page gives the computer's address
 * (https://<computer>, typed the first time it opens, or in its Settings): kept, and the page opened again as if
 * from there. Or it asks for a haptic: {haptic: "<kind>"}. Anything else is let be.
 */
static void told(id self, SEL cmd, id controller, id message) {
  (void)self, (void)cmd, (void)controller;
  id body = MSG(id)(message, sel("body"));
  if (body && MSG(bool, id)(body, sel("isKindOfClass:"), class("NSDictionary"))) {
    id kind = MSG(id, id)(body, sel("objectForKey:"), string("haptic"));
    if (kind && MSG(bool, id)(kind, sel("isKindOfClass:"), class("NSString"))) haptic(kind);
    id files = MSG(id, id)(body, sel("objectForKey:"), string("files"));
    if (files && MSG(bool, id)(files, sel("isKindOfClass:"), class("NSDictionary"))) filesAsked(self, files);
    return;
  }
  if (!body || !MSG(bool, id)(body, sel("isKindOfClass:"), class("NSString")) || !https(body)) return;
  MSG(void, id, id)(defaults(), sel("setObject:forKey:"), body, string("address"));
  open();
}

/* -- The phone's motion -------------------------------------------------------------------------------------------- */

/*
 * A page can read how the phone moves only after a tap (DeviceMotionEvent.requestPermission wants one), so its scene
 * would stay still until then. Read here instead, it is there from the start: CoreMotion's attitude (where the phone
 * points, from its gyroscope, held to gravity, its heading kept from wandering by the compass where it can), gravity,
 * and how fast the phone is turning (the gyroscope's rate, its drift taken out), at each frame the screen draws
 * (CADisplayLink), given to the page as
 *
 *   pgMotion(x, y, z, w, gx, gy, gz, rx, ry, rz, start)
 *
 * x..w the attitude as a quaternion, gx..gz gravity in the phone's own axes (in g), rx..rz the turning about the
 * phone's own axes (x across its screen, y up it, z out of it; radians a second), start how many times reading has
 * begun (each time is a new "straight ahead": CoreMotion's heading starts again from wherever the phone points). Read
 * while the app is in front; not while it is away.
 */

/* CMQuaternion, and CMAcceleration and CMRotationRate (three doubles each), as CoreMotion returns them (in registers,
   on 64-bit ARM). */
typedef struct {
  double x, y, z, w;
} Quaternion;
typedef struct {
  double x, y, z;
} Triple;

static id motion_;
static id frames_;
static double given_ = -1;
static int starts_;

/* A number, written at s with `places` decimals; where it ends. (No C library here: written out by hand.) */
static char *number(char *s, double v, int places) {
  if (v != v) v = 0;
  if (v < 0) *s++ = '-', v = -v;
  if (v > 1e9) v = 1e9;
  unsigned long long scale = 1;
  for (int i = 0; i < places; i++) scale *= 10;
  unsigned long long n = (unsigned long long)(v * (double)scale + 0.5), whole = n / scale, part = n % scale;
  char digits[24];
  int k = 0;
  do digits[k++] = (char)('0' + whole % 10), whole /= 10; while (whole);
  while (k) *s++ = digits[--k];
  if (places) {
    *s++ = '.';
    for (int i = places - 1; i >= 0; i--) digits[i] = (char)('0' + part % 10), part /= 10;
    for (int i = 0; i < places; i++) *s++ = digits[i];
  }
  return s;
}

/* CADisplayLink's target, at each frame the screen draws: the newest reading, if it is new, to the page. */
static void frame(id self, SEL cmd, id link) {
  (void)self, (void)cmd, (void)link;
  if (!motion_ || !web_) return;
  id reading = MSG(id)(motion_, sel("deviceMotion"));
  if (!reading) return;
  double at = MSG(double)(reading, sel("timestamp"));
  if (at == given_) return;
  given_ = at;
  Quaternion q = MSG(Quaternion)(MSG(id)(reading, sel("attitude")), sel("quaternion"));
  Triple g = MSG(Triple)(reading, sel("gravity"));
  Triple r = MSG(Triple)(reading, sel("rotationRate"));
  char js[320];
  char *s = js;
  for (const char *head = "window.pgMotion&&pgMotion("; *head;) *s++ = *head++;
  double values[10] = {q.x, q.y, q.z, q.w, g.x, g.y, g.z, r.x, r.y, r.z};
  for (int i = 0; i < 10; i++) s = number(s, values[i], 6), *s++ = ',';
  s = number(s, starts_, 0);
  *s++ = ')', *s = 0;
  MSG(void, id, id)(web_, sel("evaluateJavaScript:completionHandler:"), string(js), (id)0);
}

/* Reading, from now: as the app shows, and each time it comes back. The heading kept by the compass where it can. */
static void moving(id self) {
  id reader = (id)&OBJC_CLASS_$_CMMotionManager;
  if (!motion_) {
    motion_ = MSG(id)(MSG(id)(reader, sel("alloc")), sel("init"));
    MSG(void, double)(motion_, sel("setDeviceMotionUpdateInterval:"), 1.0 / 60);
  }
  if (!MSG(bool)(motion_, sel("isDeviceMotionAvailable"))) return;
  if (!MSG(bool)(motion_, sel("isDeviceMotionActive"))) {
    unsigned long kinds = MSG(unsigned long)(reader, sel("availableAttitudeReferenceFrames"));
    MSG(void, unsigned long)(motion_, sel("startDeviceMotionUpdatesUsingReferenceFrame:"),
                             kinds & 2 ? 2 /* XArbitraryCorrectedZVertical */ : 1 /* XArbitraryZVertical */);
    starts_++;
  }
  if (!frames_) {
    frames_ = MSG(id, id, SEL)(class("CADisplayLink"), sel("displayLinkWithTarget:selector:"), self, sel("frame:"));
    MSG(id)(frames_, sel("retain"));
    MSG(void, id, id)(frames_, sel("addToRunLoop:forMode:"), MSG(id)(class("NSRunLoop"), sel("mainRunLoop")), string("kCFRunLoopCommonModes"));
  }
  MSG(void, bool)(frames_, sel("setPaused:"), false);
}

/* UISceneDelegate sceneWillEnterForeground: — the app comes to the front (as it opens, too): motion read. */
static void front(id self, SEL cmd, id scene) {
  (void)cmd, (void)scene;
  moving(self);
}

/* UISceneDelegate sceneDidEnterBackground: — the app went away: nothing read until it is back. */
static void away(id self, SEL cmd, id scene) {
  (void)self, (void)cmd, (void)scene;
  if (frames_) MSG(void, bool)(frames_, sel("setPaused:"), true);
  if (motion_) MSG(void)(motion_, sel("stopDeviceMotionUpdates"));
}

/* UIWindowSceneDelegate scene:willConnectToSession:options: — the screen: a window holding the web view, the page in it. */
static void connected(id self, SEL cmd, id scene, id session, id options) {
  (void)cmd, (void)session, (void)options;
  Rect frame = MSG(Rect)(MSG(id)(scene, sel("coordinateSpace")), sel("bounds"));
  id configuration = make("WKWebViewConfiguration");
  /* The page's way to give the computer's address: window.webkit.messageHandlers.pocketgod.postMessage(address). */
  MSG(void, id, id)(MSG(id)(configuration, sel("userContentController")), sel("addScriptMessageHandler:name:"), self, string("pocketgod"));
  id web = MSG(id, Rect, id)(MSG(id)((id)&OBJC_CLASS_$_WKWebView, sel("alloc")), sel("initWithFrame:configuration:"), frame, configuration);
  release(configuration);
  MSG(void, bool)(web, sel("setOpaque:"), false);
  MSG(void, id)(web, sel("setBackgroundColor:"), backdrop());
  id scroll = MSG(id)(web, sel("scrollView"));
  MSG(void, id)(scroll, sel("setBackgroundColor:"), backdrop());
  /* The page reaches the screen's edges and keeps clear of its corners itself: nothing is inset for it, and it doesn't spring. */
  MSG(void, long)(scroll, sel("setContentInsetAdjustmentBehavior:"), 2 /* UIScrollViewContentInsetAdjustmentNever */);
  MSG(void, bool)(scroll, sel("setBounces:"), false);
  MSG(void, id)(web, sel("setNavigationDelegate:"), self);
  MSG(void, id)(web, sel("setUIDelegate:"), self);
  id controller = make("UIViewController");
  MSG(void, id)(controller, sel("setView:"), web);
  id window = MSG(id, id)(MSG(id)(class("UIWindow"), sel("alloc")), sel("initWithWindowScene:"), scene);
  MSG(void, id)(window, sel("setBackgroundColor:"), backdrop());
  MSG(void, id)(window, sel("setRootViewController:"), controller);
  MSG(void)(window, sel("makeKeyAndVisible"));
  /* The window holds the rest. One made for the screen before, which the phone let go of while the app was away, goes. */
  release(web);
  release(controller);
  if (window_) release(window_);
  window_ = window;
  web_ = web;
  moving(self);
  open();
}

/* UIWindowSceneDelegate window. */
static id windowOf(id self, SEL cmd) {
  (void)self, (void)cmd;
  return window_;
}

/* A block, as the runtime lays one out: what it does is at `invoke`, which is given the block first. */
struct block {
  void *isa;
  int32_t flags;
  int32_t reserved;
  void (*invoke)(struct block *self, long policy);
};

/*
 * WKNavigationDelegate webView:decidePolicyForNavigationAction:decisionHandler: — the page opens in the web view, as
 * it is opened here; asked for again otherwise, as on a reload, it is opened here again, a moment later. Anything
 * else (a link in an answer) goes to the app the phone has for it: Safari.
 */
static void decide(id self, SEL cmd, id webView, id action, struct block *decided) {
  (void)cmd, (void)webView;
  id url = MSG(id)(MSG(id)(action, sel("request")), sel("URL"));
  id scheme = MSG(id)(url, sel("scheme"));
  id host = MSG(id)(url, sel("host"));
  bool page = host && host_ && MSG(bool, id)(host, sel("isEqualToString:"), host_);
  bool here = page ? opening_ : is(scheme, "about") || is(scheme, "blob") || is(scheme, "data");
  /* Let through once: asked for again before it is under way, it is opened afresh. */
  if (page) opening_ = false;
  if (page && !here) MSG(void, SEL, id, double)(self, sel("performSelector:withObject:afterDelay:"), sel("reopen"), (id)0, 0.0);
  else if (!here && url) MSG(void, id, id, id)(MSG(id)(class("UIApplication"), sel("sharedApplication")), sel("openURL:options:completionHandler:"), url, MSG(id)(class("NSDictionary"), sel("dictionary")), (id)0);
  decided->invoke(decided, here ? 1 /* WKNavigationActionPolicyAllow */ : 0 /* Cancel */);
}

/*
 * WKUIDelegate webView:requestDeviceOrientationAndMotionPermissionForOrigin:initiatedByFrame:decisionHandler: — the page
 * may read how the phone is held itself too (where it is opened in Safari, it does): granted to the page's own
 * address, to no other.
 */
static void motion(id self, SEL cmd, id webView, id origin, id frame, struct block *decided) {
  (void)self, (void)cmd, (void)webView, (void)frame;
  id host = MSG(id)(origin, sel("host"));
  bool ours = host && host_ && MSG(bool, id)(host, sel("isEqualToString:"), host_);
  decided->invoke(decided, ours ? 1 /* WKPermissionDecisionGrant */ : 2 /* WKPermissionDecisionDeny */);
}

/* WKNavigationDelegate webView:didCommitNavigation: — the page is under way, whether or not the web view asked first. */
static void committed(id self, SEL cmd, id webView, id navigation) {
  (void)self, (void)cmd, (void)webView, (void)navigation;
  opening_ = false;
}

/* The page asked for again, opened here again. */
static void reopen(id self, SEL cmd) {
  (void)self, (void)cmd;
  open();
}

/* When the page was last stopped (stopped, below): never, to begin with. */
static double stoppedAt_ = -1e9;

/*
 * WKNavigationDelegate webViewWebContentProcessDidTerminate: — the page was stopped, as the phone may while the app
 * is away: opened again at once. Stopped again within a minute, it waits out the minute, should opening it be what
 * stops it.
 */
static void stopped(id self, SEL cmd, id webView) {
  (void)cmd, (void)webView;
  double since = now() - stoppedAt_;
  stoppedAt_ = now();
  double wait = since < 60 ? 60 - since : 0.0;
  MSG(void, SEL, id, double)(self, sel("performSelector:withObject:afterDelay:"), sel("reopen"), (id)0, wait);
}


/* -- The phone's files --------------------------------------------------------------------------------------------- */

/*
 * The page asks, for an agent on the computer, {files: {id, op, ...}}; the answer goes back to it as
 * pgFiles(id, answer). Paths are "<folder>/<path in it>": each folder the user let agents read, by its name, and
 * "Downloads". An app sees a folder only once the user picks it in the Files app's own picker; it is kept as a
 * bookmark (in the app's settings) and opened for each request. Writing goes only into the folder picked as Downloads
 * (it must be called Downloads), and nowhere else: a path is put together from its parts, none of them "..", and must
 * still be inside its folder once its links are followed.
 *
 *   grants           {read: [{name}], write: {name} or null}
 *   grant {kind}     the Files picker, for a folder to read ("read") or the Downloads folder ("write")
 *   forget {name}    a folder no longer read
 *   list {path}      [{name, dir, size}]: "" gives the folders themselves
 *   read {path, max} {kind: "text", text} or {kind: "binary", size, type}
 *   write {path, text}  only under Downloads
 */

typedef struct {
  unsigned long location, length;
} Range;

static id pendingId_;          /* the request a picker is open for, and what it picks */
static long pendingKind_;

static id dict(void) { return MSG(id)(class("NSMutableDictionary"), sel("dictionary")); }
static void put(id d, const char *key, id value) { if (value) MSG(void, id, id)(d, sel("setObject:forKey:"), value, string(key)); }
static id yes(bool v) { return MSG(id, bool)(class("NSNumber"), sel("numberWithBool:"), v); }
static id count(long long v) { return MSG(id, long long)(class("NSNumber"), sel("numberWithLongLong:"), v); }
static id said(id d, const char *key) {
  id v = MSG(id, id)(d, sel("objectForKey:"), string(key));
  return v && MSG(bool, id)(v, sel("isKindOfClass:"), class("NSString")) ? v : 0;
}

/* The answer, to the page: pgFiles(id, answer). */
static void answer(id ident, id body) {
  if (!web_ || !ident) return;
  id pair = MSG(id)(class("NSMutableArray"), sel("array"));
  MSG(void, id)(pair, sel("addObject:"), ident);
  MSG(void, id)(pair, sel("addObject:"), body);
  id error = 0;
  id data = MSG(id, id, unsigned long, id *)(class("NSJSONSerialization"), sel("dataWithJSONObject:options:error:"), pair, 0, &error);
  if (!data) return;
  id json = MSG(id, id, unsigned long)(MSG(id)(class("NSString"), sel("alloc")), sel("initWithData:encoding:"), data, 4);
  id head = string("(function(a){window.pgFiles&&pgFiles(a[0],a[1])})(");
  id js = MSG(id, id)(MSG(id, id)(head, sel("stringByAppendingString:"), json), sel("stringByAppendingString:"), string(")"));
  release(json);
  MSG(void, id, id)(web_, sel("evaluateJavaScript:completionHandler:"), js, (id)0);
}
static void refuse(id ident, const char *why) {
  id d = dict();
  put(d, "ok", yes(false));
  put(d, "text", string(why));
  answer(ident, d);
}

/* The kept folders: {name, bookmark} each; the one for writing. */
static id readKept(void) {
  id a = MSG(id, id)(defaults(), sel("arrayForKey:"), string("files.read"));
  return a ? a : MSG(id)(class("NSArray"), sel("array"));
}
static id writeKept(void) { return MSG(id, id)(defaults(), sel("dictionaryForKey:"), string("files.write")); }

static id writeKept(void);
static id readKept(void);

/* A kept folder, opened: its URL, with access started (stopped by done()), or nothing. Its bookmark, gone stale (the
   folder moved, say), is made again and kept. */
static id opened(id kept) {
  id data = kept ? MSG(id, id)(kept, sel("objectForKey:"), string("bookmark")) : 0;
  if (!data) return 0;
  bool stale = false;
  id error = 0;
  id url = MSG(id, id, unsigned long, id, bool *, id *)(class("NSURL"), sel("URLByResolvingBookmarkData:options:relativeToURL:bookmarkDataIsStale:error:"), data, 0, (id)0, &stale, &error);
  if (!url) return 0;
  MSG(bool)(url, sel("startAccessingSecurityScopedResource"));
  if (stale) {
    id fresh = MSG(id, unsigned long, id, id, id *)(url, sel("bookmarkDataWithOptions:includingResourceValuesForKeys:relativeToURL:error:"), 0, (id)0, (id)0, &error);
    id name = MSG(id, id)(kept, sel("objectForKey:"), string("name"));
    if (fresh && name) {
      id again = MSG(id)(kept, sel("mutableCopy"));
      MSG(void, id, id)(again, sel("setObject:forKey:"), fresh, string("bookmark"));
      id w = writeKept();
      if (w && MSG(bool, id)(MSG(id, id)(w, sel("objectForKey:"), string("name")), sel("isEqualToString:"), name)) {
        MSG(void, id, id)(defaults(), sel("setObject:forKey:"), again, string("files.write"));
      } else {
        id all = MSG(id)(readKept(), sel("mutableCopy"));
        unsigned long n = MSG(unsigned long)(all, sel("count"));
        for (unsigned long i = 0; i < n; i++) {
          id k = MSG(id, unsigned long)(all, sel("objectAtIndex:"), i);
          if (MSG(bool, id)(MSG(id, id)(k, sel("objectForKey:"), string("name")), sel("isEqualToString:"), name))
            MSG(void, unsigned long, id)(all, sel("replaceObjectAtIndex:withObject:"), i, again);
        }
        MSG(void, id, id)(defaults(), sel("setObject:forKey:"), all, string("files.read"));
        release(all);
      }
      release(again);
    }
  }
  return url;
}
static void done(id url) { if (url) MSG(void)(url, sel("stopAccessingSecurityScopedResource")); }

/* The kept folder a path starts with: the folder for writing when it is "Downloads"; *writable says which. */
static id keptFor(id name, bool *writable) {
  *writable = false;
  id w = writeKept();
  if (w && MSG(bool, id)(MSG(id, id)(w, sel("objectForKey:"), string("name")), sel("isEqualToString:"), name)) {
    *writable = true;
    return w;
  }
  id all = readKept();
  unsigned long n = MSG(unsigned long)(all, sel("count"));
  for (unsigned long i = 0; i < n; i++) {
    id k = MSG(id, unsigned long)(all, sel("objectAtIndex:"), i);
    if (MSG(bool, id)(MSG(id, id)(k, sel("objectForKey:"), string("name")), sel("isEqualToString:"), name)) return k;
  }
  return 0;
}

static id fileManager(void) { return MSG(id)(class("NSFileManager"), sel("defaultManager")); }

/* A path with its links followed (and "/private" left off the front, as iOS does for a place that exists). */
static id followed(id url) {
  return MSG(id)(MSG(id)(MSG(id)(url, sel("URLByStandardizingPath")), sel("URLByResolvingSymlinksInPath")), sel("path"));
}

/*
 * The URL for a path inside root, from its parts (parts[from] on; none may be "." or ".."), or nothing if it would lead
 * outside root. The nearest part of it that exists, its links followed, must be root or inside it; below that come
 * only plain names, still to be made.
 */
static id inside(id root, id parts, unsigned long from) {
  id url = root;
  unsigned long n = MSG(unsigned long)(parts, sel("count"));
  for (unsigned long i = from; i < n; i++) {
    id part = MSG(id, unsigned long)(parts, sel("objectAtIndex:"), i);
    if (is(part, ".") || is(part, "..")) return 0;
    url = MSG(id, id)(url, sel("URLByAppendingPathComponent:"), part);
  }
  id near = url;
  for (int up = 0; !MSG(bool, id)(fileManager(), sel("fileExistsAtPath:"), MSG(id)(near, sel("path"))); up++) {
    if (up > 64) return 0;
    near = MSG(id)(near, sel("URLByDeletingLastPathComponent"));
  }
  id rootPath = followed(root), path = followed(near);
  id prefix = MSG(id, id)(rootPath, sel("stringByAppendingString:"), string("/"));
  if (!MSG(bool, id)(path, sel("isEqualToString:"), rootPath) && !MSG(bool, id)(path, sel("hasPrefix:"), prefix)) return 0;
  return url;
}

static void listRoots(id ident) {
  id out = MSG(id)(class("NSMutableArray"), sel("array"));
  id all = readKept();
  unsigned long n = MSG(unsigned long)(all, sel("count"));
  for (unsigned long i = 0; i < n; i++) {
    id e = dict();
    put(e, "name", MSG(id, id)(MSG(id, unsigned long)(all, sel("objectAtIndex:"), i), sel("objectForKey:"), string("name")));
    put(e, "dir", yes(true));
    MSG(void, id)(out, sel("addObject:"), e);
  }
  id w = writeKept();
  if (w) {
    id e = dict();
    put(e, "name", string("Downloads"));
    put(e, "dir", yes(true));
    MSG(void, id)(out, sel("addObject:"), e);
  }
  id d = dict();
  put(d, "ok", yes(true));
  put(d, "entries", out);
  answer(ident, d);
}

/* list, read and write, on one path. */
static void onPath(id ident, id op, id path, id ask) {
  path = MSG(id, id, id)(path, sel("stringByReplacingOccurrencesOfString:withString:"), string("\\"), string("/"));
  id all = MSG(id, id)(path, sel("componentsSeparatedByString:"), string("/"));
  id parts = MSG(id)(class("NSMutableArray"), sel("array"));
  unsigned long given = MSG(unsigned long)(all, sel("count"));
  for (unsigned long i = 0; i < given; i++) {
    id part = MSG(id, unsigned long)(all, sel("objectAtIndex:"), i);
    if (MSG(unsigned long)(part, sel("length"))) MSG(void, id)(parts, sel("addObject:"), part);
  }
  if (!MSG(unsigned long)(parts, sel("count"))) {
    if (is(op, "list")) return listRoots(ident);
    return refuse(ident, "Name a file in one of the folders.");
  }
  id first = MSG(id, unsigned long)(parts, sel("objectAtIndex:"), 0);
  bool writable = false;
  id kept = keptFor(first, &writable);
  if (!kept) return refuse(ident, "No such folder here: the user hasn't let agents read it.");
  if (is(op, "write") && !writable) return refuse(ident, "Refused: agents may write only in Downloads on this phone.");
  id root = opened(kept);
  if (!root) return refuse(ident, "That folder can't be opened any more: the user may pick it again in Settings.");
  id url = inside(root, parts, 1);
  if (!url) {
    done(root);
    return refuse(ident, "Refused: that path leads outside its folder.");
  }
  id fm = fileManager();
  id d = dict();
  id error = 0;
  if (is(op, "list")) {
    id items = MSG(id, id, id, unsigned long, id *)(fm, sel("contentsOfDirectoryAtURL:includingPropertiesForKeys:options:error:"), url, (id)0, 4 /* skip hidden */, &error);
    if (!items) { done(root); return refuse(ident, "It couldn't be listed (not a folder, or not there)."); }
    id out = MSG(id)(class("NSMutableArray"), sel("array"));
    unsigned long n = MSG(unsigned long)(items, sel("count"));
    for (unsigned long i = 0; i < n && i < 500; i++) {
      id item = MSG(id, unsigned long)(items, sel("objectAtIndex:"), i);
      bool dir = false;
      MSG(bool, id, bool *)(fm, sel("fileExistsAtPath:isDirectory:"), MSG(id)(item, sel("path")), &dir);
      id attrs = MSG(id, id, id *)(fm, sel("attributesOfItemAtPath:error:"), MSG(id)(item, sel("path")), (id *)0);
      id e = dict();
      put(e, "name", MSG(id)(item, sel("lastPathComponent")));
      put(e, "dir", yes(dir));
      put(e, "size", attrs ? MSG(id, id)(attrs, sel("objectForKey:"), string("NSFileSize")) : count(0));
      MSG(void, id)(out, sel("addObject:"), e);
    }
    put(d, "ok", yes(true));
    put(d, "entries", out);
  } else if (is(op, "read")) {
    id attrs = MSG(id, id, id *)(fm, sel("attributesOfItemAtPath:error:"), MSG(id)(url, sel("path")), (id *)0);
    long long size = attrs ? MSG(long long)(MSG(id, id)(attrs, sel("objectForKey:"), string("NSFileSize")), sel("longLongValue")) : -1;
    id max = MSG(id, id)(ask, sel("objectForKey:"), string("max"));
    long long most = max ? MSG(long long)(max, sel("longLongValue")) : 200000;
    if (size < 0) { done(root); return refuse(ident, "No such file."); }
    id data = MSG(id, id, unsigned long, id *)(class("NSData"), sel("dataWithContentsOfURL:options:error:"), url, 1 /* mapped if safe */, &error);
    if (!data) { done(root); return refuse(ident, "It couldn't be read."); }
    unsigned long length = MSG(unsigned long)(data, sel("length"));
    if ((long long)length > most) data = MSG(id, Range)(data, sel("subdataWithRange:"), (Range){0, (unsigned long)most});
    const unsigned char *bytes = MSG(const unsigned char *)(data, sel("bytes"));
    unsigned long look = MSG(unsigned long)(data, sel("length"));
    bool text = true;
    for (unsigned long i = 0; i < look && i < 8000; i++) if (!bytes[i]) { text = false; break; }
    id words = 0;
    /* Cut short in the middle of a character, the text is read up to that character. */
    for (unsigned long less = 0; text && !words && less < 4 && less < look; less++) {
      id part = less ? MSG(id, Range)(data, sel("subdataWithRange:"), (Range){0, look - less}) : data;
      words = MSG(id, id, unsigned long)(MSG(id)(class("NSString"), sel("alloc")), sel("initWithData:encoding:"), part, 4);
    }
    put(d, "ok", yes(true));
    put(d, "size", count(size));
    if (words) {
      put(d, "kind", string("text"));
      put(d, "text", (long long)length > most ? MSG(id, id)(words, sel("stringByAppendingString:"), string("\n(... the rest left out)")) : words);
      release(words);
    } else {
      put(d, "kind", string("binary"));
      put(d, "type", MSG(id)(url, sel("pathExtension")));
    }
  } else if (is(op, "write")) {
    id text = said(ask, "text");
    if (!text) text = string("");
    MSG(bool, id, bool, id, id *)(fm, sel("createDirectoryAtURL:withIntermediateDirectories:attributes:error:"), MSG(id)(url, sel("URLByDeletingLastPathComponent")), true, (id)0, (id *)0);
    bool ok = MSG(bool, id, bool, unsigned long, id *)(text, sel("writeToURL:atomically:encoding:error:"), url, true, 4, &error);
    put(d, "ok", yes(ok));
    put(d, "text", ok ? MSG(id, id)(string("Written on the phone: "), sel("stringByAppendingString:"), path) : string("It couldn't be written."));
  } else {
    put(d, "ok", yes(false));
    put(d, "text", string("Not something this phone does."));
  }
  done(root);
  answer(ident, d);
}

static void filesAsked(id self, id ask) {
  id ident = said(ask, "id");
  id op = said(ask, "op");
  if (!ident || !op) return;
  if (is(op, "grants")) {
    id d = dict();
    put(d, "ok", yes(true));
    id read = MSG(id)(class("NSMutableArray"), sel("array"));
    id all = readKept();
    unsigned long n = MSG(unsigned long)(all, sel("count"));
    for (unsigned long i = 0; i < n; i++) {
      id e = dict();
      put(e, "name", MSG(id, id)(MSG(id, unsigned long)(all, sel("objectAtIndex:"), i), sel("objectForKey:"), string("name")));
      MSG(void, id)(read, sel("addObject:"), e);
    }
    put(d, "read", read);
    id w = writeKept();
    if (w) {
      id e = dict();
      put(e, "name", string("Downloads"));
      put(d, "write", e);
    }
    return answer(ident, d);
  }
  if (is(op, "forget")) {
    id name = said(ask, "name");
    id kept = MSG(id)(class("NSMutableArray"), sel("array"));
    id all = readKept();
    unsigned long n = MSG(unsigned long)(all, sel("count"));
    for (unsigned long i = 0; i < n; i++) {
      id k = MSG(id, unsigned long)(all, sel("objectAtIndex:"), i);
      if (!name || !MSG(bool, id)(MSG(id, id)(k, sel("objectForKey:"), string("name")), sel("isEqualToString:"), name)) MSG(void, id)(kept, sel("addObject:"), k);
    }
    MSG(void, id, id)(defaults(), sel("setObject:forKey:"), kept, string("files.read"));
    id d = dict();
    put(d, "ok", yes(true));
    return answer(ident, d);
  }
  if (is(op, "grant")) {
    if (pendingId_) refuse(pendingId_, "Another folder was asked for.");
    if (pendingId_) release(pendingId_);
    pendingId_ = MSG(id)(ident, sel("copy"));
    pendingKind_ = is(said(ask, "kind"), "write") ? 1 : 0;
    id types = MSG(id, id)(class("NSArray"), sel("arrayWithObject:"), string("public.folder"));
    id picker = MSG(id, id, unsigned long)(MSG(id)(class("UIDocumentPickerViewController"), sel("alloc")), sel("initWithDocumentTypes:inMode:"), types, 1 /* open */);
    MSG(void, id)(picker, sel("setDelegate:"), self);
    id top = MSG(id)(window_, sel("rootViewController"));
    MSG(void, id, bool, id)(top, sel("presentViewController:animated:completion:"), picker, true, (id)0);
    release(picker);
    return;
  }
  id path = said(ask, "path");
  if (!path) path = string("");
  onPath(ident, op, path, ask);
}

/* UIDocumentPickerDelegate documentPicker:didPickDocumentsAtURLs: — the folder the user picked: kept (as a bookmark). */
static void picked(id self, SEL cmd, id picker, id urls) {
  (void)self, (void)cmd, (void)picker;
  id ident = pendingId_;
  pendingId_ = 0;
  if (!ident) return;
  id url = MSG(id)(urls, sel("firstObject"));
  if (!url) { refuse(ident, "Nothing was picked."); release(ident); return; }
  id name = MSG(id)(url, sel("lastPathComponent"));
  if (pendingKind_ == 1 && !is(name, "Downloads")) {
    refuse(ident, "That folder isn't Downloads: agents may write only there. Pick Downloads (On My iPhone, or iCloud Drive).");
    release(ident);
    return;
  }
  MSG(bool)(url, sel("startAccessingSecurityScopedResource"));
  id error = 0;
  id bookmark = MSG(id, unsigned long, id, id, id *)(url, sel("bookmarkDataWithOptions:includingResourceValuesForKeys:relativeToURL:error:"), 0, (id)0, (id)0, &error);
  MSG(void)(url, sel("stopAccessingSecurityScopedResource"));
  if (!bookmark) { refuse(ident, "That folder can't be kept."); release(ident); return; }
  id kept = dict();
  put(kept, "bookmark", bookmark);
  if (pendingKind_ == 1) {
    put(kept, "name", string("Downloads"));
    MSG(void, id, id)(defaults(), sel("setObject:forKey:"), kept, string("files.write"));
  } else {
    /* A name of its own among the folders kept: its name, or its name with a number after it. */
    id all = MSG(id)(readKept(), sel("mutableCopy"));
    id unique = name;
    bool clash = true;
    for (int n = 2; clash && n < 50; n++) {
      clash = false;
      unsigned long count_ = MSG(unsigned long)(all, sel("count"));
      for (unsigned long i = 0; i < count_; i++) {
        if (MSG(bool, id)(MSG(id, id)(MSG(id, unsigned long)(all, sel("objectAtIndex:"), i), sel("objectForKey:"), string("name")), sel("isEqualToString:"), unique)) clash = true;
      }
      if (is(unique, "Downloads")) clash = true;
      if (clash) {
        char tail[4] = {' ', 0, 0, 0};
        if (n < 10) tail[1] = (char)('0' + n);
        else tail[1] = (char)('0' + n / 10), tail[2] = (char)('0' + n % 10);
        unique = MSG(id, id)(name, sel("stringByAppendingString:"), string(tail));
      }
    }
    put(kept, "name", unique);
    MSG(void, id)(all, sel("addObject:"), kept);
    MSG(void, id, id)(defaults(), sel("setObject:forKey:"), all, string("files.read"));
    release(all);
    name = unique;
  }
  id d = dict();
  put(d, "ok", yes(true));
  put(d, "name", name);
  answer(ident, d);
  release(ident);
}

/* UIDocumentPickerDelegate documentPickerWasCancelled: */
static void cancelled(id self, SEL cmd, id picker) {
  (void)self, (void)cmd, (void)picker;
  if (!pendingId_) return;
  refuse(pendingId_, "");
  release(pendingId_);
  pendingId_ = 0;
}

static void conform(Class cls, const char *name) {
  Protocol *protocol = objc_getProtocol(name);
  if (protocol) class_addProtocol(cls, protocol);
}

int main(int argc, char *argv[]) {
  Class delegate = objc_allocateClassPair(objc_getClass("UIResponder"), "PGAppDelegate", 0);
  class_addMethod(delegate, sel("application:didFinishLaunchingWithOptions:"), (IMP)launched, "B@:@@");
  conform(delegate, "UIApplicationDelegate");
  objc_registerClassPair(delegate);

  /* Named in the app's Info.plist (scripts/build-ipa.mjs) as its scenes' delegate; the web view's too. */
  Class scene = objc_allocateClassPair(objc_getClass("UIResponder"), "PGSceneDelegate", 0);
  class_addMethod(scene, sel("scene:willConnectToSession:options:"), (IMP)connected, "v@:@@@");
  class_addMethod(scene, sel("window"), (IMP)windowOf, "@@:");
  class_addMethod(scene, sel("webView:decidePolicyForNavigationAction:decisionHandler:"), (IMP)decide, "v@:@@@?");
  class_addMethod(scene, sel("webView:didCommitNavigation:"), (IMP)committed, "v@:@@");
  class_addMethod(scene, sel("reopen"), (IMP)reopen, "v@:");
  class_addMethod(scene, sel("webViewWebContentProcessDidTerminate:"), (IMP)stopped, "v@:@");
  class_addMethod(scene, sel("userContentController:didReceiveScriptMessage:"), (IMP)told, "v@:@@");
  class_addMethod(scene, sel("webView:requestDeviceOrientationAndMotionPermissionForOrigin:initiatedByFrame:decisionHandler:"), (IMP)motion, "v@:@@@@?");
  class_addMethod(scene, sel("frame:"), (IMP)frame, "v@:@");
  class_addMethod(scene, sel("sceneWillEnterForeground:"), (IMP)front, "v@:@");
  class_addMethod(scene, sel("sceneDidEnterBackground:"), (IMP)away, "v@:@");
  class_addMethod(scene, sel("documentPicker:didPickDocumentsAtURLs:"), (IMP)picked, "v@:@@");
  class_addMethod(scene, sel("documentPickerWasCancelled:"), (IMP)cancelled, "v@:@");
  conform(scene, "UIWindowSceneDelegate");
  conform(scene, "WKNavigationDelegate");
  conform(scene, "WKScriptMessageHandler");
  conform(scene, "WKUIDelegate");
  conform(scene, "UIDocumentPickerDelegate");
  objc_registerClassPair(scene);

  id name = MSG(id, const char *)(MSG(id)(class("NSString"), sel("alloc")), sel("initWithUTF8String:"), "PGAppDelegate");
  return UIApplicationMain(argc, argv, 0, name);
}
