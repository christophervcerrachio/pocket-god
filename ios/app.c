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
 * one place agents may write here.
 *
 * The page never stays blank (see "The page's start, watched", below): it tells the app when it has started; should it
 * say nothing within 10 seconds while the app is in front, or its web process stop before it started, the app opens
 * it again in a fresh web view (a new process) without its 3D scene, kept so for this version of the app, and the
 * page says why in Settings; should even that not start, the app says so itself, and a tap tries again. Before the
 * page runs, the app tells it what it was built for (the phone and iOS named in devices.json: Info.plist's PGModel,
 * PGSystem and PGTier) as window.PG_DEVICE, and, without its 3D scene, window.PG_SAFE.
 *
 * The app keeps a start log (see "The start log", below): its own steps and the page's, timed. It stays out of sight
 * and comes up by itself, at the foot of the screen, only when a start goes wrong, with keys to open the page again,
 * without its 3D scene, or without the phone's motion (0.0.8 showed it always, while iOS 16's black screen was found
 * out: the phone's motion, given to the page at every frame from the moment it opened).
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

/* The phone's own background (dark: the app is, whatever the phone is set to): behind the page while it comes, and
   wherever it doesn't reach. */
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
/* The scene's delegate (the one object the app's timers and taps go to); whether the page has said it started, or
   shown its own notice; whether its 3D scene is off (safe mode); whether the app is in front; the app's own notice. */
static id delegate_;
static bool started_, failed_, safe_, front_;
static id notice_;
static void arm(void);
/* Set from the moment the page is opened here until it is under way: then, and only then, is its address let through. */
static bool opening_;
/* The host the page is opened as. */
static id host_;

/* -- The start log ------------------------------------------------------------------------------------------------- */

/*
 * What happened as the app started, kept from the start, and shown at the foot of the screen only when the start goes
 * wrong (reveal: no word from the page in 10 seconds, its web process stopped before it started, its own notice or
 * the app's): the app's own steps and the page's ({log: "..."}), each with the seconds since the app started. Its first line says how long it has been, and how long since the page last
 * said it was alive ({beat}, each second); a tap on it folds the log away or opens it again. Three keys: open the page
 * again (a fresh web view), its 3D scene off or on, the phone's motion off or on. The log's text can be selected and
 * copied.
 */
static double t0_;
static id logLines_;
static id panel_, header_, text_, againKey_, sceneKey_, motionKey_;
static bool folded_, motionOn_ = true;
static double beatAt_ = -1;
static long motionSent_;
static char *number(char *s, double v, int places);
static id join(id a, id b);
typedef struct {
  unsigned long location, length;
} Span;
/* UIEdgeInsets. */
typedef struct {
  double top, left, bottom, right;
} Insets;
static id numberText(double v, int places) {
  char t[40];
  char *e = number(t, v, places);
  *e = 0;
  return string(t);
}
static void redraw(void) {
  if (!text_ || !logLines_) return;
  id all = MSG(id, id)(logLines_, sel("componentsJoinedByString:"), string("\n"));
  MSG(void, id)(text_, sel("setText:"), all);
  unsigned long n = MSG(unsigned long)(all, sel("length"));
  if (n) MSG(void, Span)(text_, sel("scrollRangeToVisible:"), (Span){n - 1, 1});
}
/* A line in the log. */
static void say(id what) {
  if (!logLines_) logLines_ = MSG(id)(MSG(id)(class("NSMutableArray"), sel("alloc")), sel("init"));
  id line = join(join(numberText(now() - t0_, 1), string(" s  ")), what ? what : string("?"));
  MSG(void, id)(logLines_, sel("addObject:"), line);
  while (MSG(unsigned long)(logLines_, sel("count")) > 150) MSG(void, unsigned long)(logLines_, sel("removeObjectAtIndex:"), 0);
  redraw();
}
static void sayC(const char *what) { say(string(what)); }
static id monospaced(double size, double weight) {
  return MSG(id, double, double)(class("UIFont"), sel("monospacedSystemFontOfSize:weight:"), size, weight);
}
static id white(double w, double alpha) { return MSG(id, double, double)(class("UIColor"), sel("colorWithWhite:alpha:"), w, alpha); }
static id key(const char *action) {
  id b = MSG(id, long)(class("UIButton"), sel("buttonWithType:"), 1 /* UIButtonTypeSystem */);
  MSG(void, id, SEL, unsigned long)(b, sel("addTarget:action:forControlEvents:"), delegate_, sel(action), 64 /* UIControlEventTouchUpInside */);
  MSG(void, id)(MSG(id)(b, sel("titleLabel")), sel("setFont:"), monospaced(12, 0.23));
  MSG(void, id)(panel_, sel("addSubview:"), b);
  return b;
}
static void title(id b, const char *text) { MSG(void, id, unsigned long)(b, sel("setTitle:forState:"), string(text), 0); }
static void keys(void) {
  if (!panel_) return;
  title(againKey_, "Open again");
  title(sceneKey_, safe_ ? "3D: off" : "3D: on");
  title(motionKey_, motionOn_ ? "Motion: on" : "Motion: off");
}
/* Across the foot of the screen, above the home indicator: its first line alone (folded), or the log and its keys. */
static void place(void) {
  if (!panel_ || !window_) return;
  Rect b = MSG(Rect)(window_, sel("bounds"));
  Insets safe = MSG(Insets)(window_, sel("safeAreaInsets"));
  double w = b.width - 16, h = folded_ ? 34 : b.height * 0.4;
  if (!folded_ && h > 340) h = 340;
  MSG(void, Rect)(panel_, sel("setFrame:"), (Rect){8, b.height - safe.bottom - h - 4, w, h});
  MSG(void, Rect)(header_, sel("setFrame:"), (Rect){12, 6, w - 24, 22});
  double k = (w - 24) / 3;
  MSG(void, Rect)(againKey_, sel("setFrame:"), (Rect){12, 32, k - 4, 30});
  MSG(void, Rect)(sceneKey_, sel("setFrame:"), (Rect){12 + k, 32, k - 4, 30});
  MSG(void, Rect)(motionKey_, sel("setFrame:"), (Rect){12 + 2 * k, 32, k - 4, 30});
  MSG(void, Rect)(text_, sel("setFrame:"), (Rect){4, 64, w - 8, h > 68 ? h - 68 : 0});
  MSG(void, bool)(againKey_, sel("setHidden:"), folded_);
  MSG(void, bool)(sceneKey_, sel("setHidden:"), folded_);
  MSG(void, bool)(motionKey_, sel("setHidden:"), folded_);
  MSG(void, bool)(text_, sel("setHidden:"), folded_);
}
static void makePanel(void) {
  if (panel_ || !window_ || !delegate_) return;
  panel_ = MSG(id, Rect)(MSG(id)(class("UIView"), sel("alloc")), sel("initWithFrame:"), (Rect){0, 0, 100, 100});
  MSG(void, id)(panel_, sel("setBackgroundColor:"), white(0.04, 0.84));
  MSG(void, double)(MSG(id)(panel_, sel("layer")), sel("setCornerRadius:"), 12.0);
  MSG(void, bool)(panel_, sel("setClipsToBounds:"), true);
  header_ = MSG(id, Rect)(MSG(id)(class("UILabel"), sel("alloc")), sel("initWithFrame:"), (Rect){0, 0, 10, 10});
  MSG(void, id)(header_, sel("setFont:"), monospaced(12, 0.23));
  MSG(void, id)(header_, sel("setTextColor:"), white(1, 0.95));
  MSG(void, bool)(header_, sel("setUserInteractionEnabled:"), true);
  id tap = MSG(id, id, SEL)(MSG(id)(class("UITapGestureRecognizer"), sel("alloc")), sel("initWithTarget:action:"), delegate_, sel("fold"));
  MSG(void, id)(header_, sel("addGestureRecognizer:"), tap);
  release(tap);
  MSG(void, id)(panel_, sel("addSubview:"), header_);
  againKey_ = key("again");
  sceneKey_ = key("toggleScene");
  motionKey_ = key("toggleMotion");
  text_ = MSG(id, Rect)(MSG(id)(class("UITextView"), sel("alloc")), sel("initWithFrame:"), (Rect){0, 0, 10, 10});
  MSG(void, bool)(text_, sel("setEditable:"), false);
  MSG(void, bool)(text_, sel("setSelectable:"), true);
  MSG(void, id)(text_, sel("setBackgroundColor:"), MSG(id)(class("UIColor"), sel("clearColor")));
  MSG(void, id)(text_, sel("setTextColor:"), white(1, 0.9));
  MSG(void, id)(text_, sel("setFont:"), monospaced(11, 0));
  MSG(void, id)(panel_, sel("addSubview:"), text_);
  MSG(void, bool)(panel_, sel("setHidden:"), true);
  MSG(void, id)(window_, sel("addSubview:"), panel_);
  keys();
  place();
  redraw();
}
/* The log, brought into sight (once; it stays): the start went wrong. */
static bool shown_;
static void reveal(void) {
  if (!panel_) makePanel();
  if (!panel_ || shown_) return;
  shown_ = true;
  MSG(void, bool)(panel_, sel("setHidden:"), false);
  MSG(void, id)(window_, sel("bringSubviewToFront:"), panel_);
  MSG(id, double, id, SEL, id, bool)(class("NSTimer"), sel("scheduledTimerWithTimeInterval:target:selector:userInfo:repeats:"), 0.5, delegate_, sel("tick"), (id)0, true);
  keys();
  place();
  redraw();
}
/* Each half second: the first line again (the time, the page's last word), the keys, the place. */
static void tick(id self, SEL cmd) {
  (void)self, (void)cmd;
  if (!header_) return;
  id h = join(join(string("Start log  "), numberText(now() - t0_, 1)), string(" s  page "));
  if (beatAt_ < 0) h = join(h, string("silent"));
  else h = join(join(join(h, string("alive ")), numberText(now() - beatAt_, 1)), string(" s ago"));
  if (started_) h = join(h, string(", started"));
  if (motionSent_) h = join(join(h, string("  motion ")), numberText((double)motionSent_, 0));
  h = join(h, string(folded_ ? "  (tap: open)" : "  (tap: fold)"));
  MSG(void, id)(header_, sel("setText:"), h);
  keys();
  place();
}

/* UIApplicationDelegate application:didFinishLaunchingWithOptions: — the page, read from the app. */
static bool launched(id self, SEL cmd, id application, id options) {
  (void)self, (void)cmd, (void)application, (void)options;
  id path = MSG(id, id, id)(MSG(id)(class("NSBundle"), sel("mainBundle")), sel("pathForResource:ofType:"), string("index"), string("html"));
  page_ = MSG(id, id)(MSG(id)(class("NSData"), sel("alloc")), sel("initWithContentsOfFile:"), path);
  if (!page_) sayC("the page isn't in the app (index.html)");
  else say(join(join(string("app launched; the page in it: "), numberText(MSG(unsigned long)(page_, sel("length")) / 1024.0, 0)), string(" kB")));
  return true;
}

/* UIApplicationDelegate applicationDidReceiveMemoryWarning: */
static void lowMemory(id self, SEL cmd, id application) {
  (void)self, (void)cmd, (void)application;
  sayC("memory warning");
}

/* Open the page, as if from the computer's address: https://<computer>/index.html, or NOWHERE until it is known. */
static void open(void) {
  id saved = MSG(id, id)(defaults(), sel("stringForKey:"), string("address"));
  id address = saved ? https(MSG(id, id)(saved, sel("stringByAppendingString:"), string("/index.html"))) : 0;
  if (!address) address = MSG(id, id)(class("NSURL"), sel("URLWithString:"), string(NOWHERE));
  if (host_) release(host_);
  host_ = MSG(id)(MSG(id)(address, sel("host")), sel("copy"));
  opening_ = true;
  started_ = failed_ = false;
  beatAt_ = -1;
  say(join(join(string("opening the page as "), host_), string(safe_ ? ", 3D scene off" : "")));
  MSG(id, id, id, id, id)(web_, sel("loadData:MIMEType:characterEncodingName:baseURL:"), page_, string("text/html"), string("utf-8"), address);
  arm();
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
static void begun(void);

/*
 * Whether this phone's Tailscale is on ({net: true}, asked when the computer can't be reached): a tunnel (utun) with
 * one of Tailscale's addresses (IPv4 100.64.0.0/10, IPv6 fd7a:115c:a1e0::/48), told to the page as
 * pgNet({tailscale: true | false}), so its advice names the side that is off. A cellular network's shared 100.64
 * addresses are on its own interface, never a tunnel.
 */
static bool tailscaleOn(void) {
  struct ifaddrs *list = 0;
  bool on = false;
  if (getifaddrs(&list) != 0) return false;
  for (struct ifaddrs *i = list; i && !on; i = i->ifa_next) {
    const char *n = i->ifa_name;
    const uint8_t *a = (const uint8_t *)i->ifa_addr;
    if (!a || !n || !(i->ifa_flags & 0x1) || n[0] != 'u' || n[1] != 't' || n[2] != 'u' || n[3] != 'n') continue;
    if (a[1] == 2) on = a[4] == 100 && (a[5] & 0xC0) == 0x40;
    else if (a[1] == 30) on = a[8] == 0xfd && a[9] == 0x7a && a[10] == 0x11 && a[11] == 0x5c && a[12] == 0xa1 && a[13] == 0xe0;
  }
  freeifaddrs(list);
  return on;
}
static void net(void) {
  if (!web_) return;
  id js = string(tailscaleOn() ? "window.pgNet&&pgNet({tailscale:true})" : "window.pgNet&&pgNet({tailscale:false})");
  MSG(void, id, id)(web_, sel("evaluateJavaScript:completionHandler:"), js, (id)0);
}

/*
 * A pairing link, from the code PocketGod's window on the computer shows, scanned with the phone's own camera:
 * pocketgod://pair?a=<computer>&c=<code>. The computer's address is kept (as if typed), the page opened again there,
 * and, once it has started, given the code (pgPair) to trade for the phone key: once, within its 10 minutes.
 */
static id pair_;
static bool codeOk(id code) {
  const char *c = code ? MSG(const char *)(code, sel("UTF8String")) : 0;
  int n = 0;
  if (!c) return false;
  for (; c[n]; n++) if (!((c[n] >= 'a' && c[n] <= 'z') || (c[n] >= '0' && c[n] <= '9') || c[n] == '-')) return false;
  return n >= 6 && n <= 32;
}
static bool takeLink(id url) {
  if (!url || !is(MSG(id)(url, sel("scheme")), "pocketgod") || !is(MSG(id)(url, sel("host")), "pair")) return false;
  id parts = MSG(id, id, bool)(class("NSURLComponents"), sel("componentsWithURL:resolvingAgainstBaseURL:"), url, false);
  id items = parts ? MSG(id)(parts, sel("queryItems")) : 0;
  unsigned long n = items ? MSG(unsigned long)(items, sel("count")) : 0;
  id a = 0, c = 0;
  for (unsigned long i = 0; i < n; i++) {
    id item = MSG(id, unsigned long)(items, sel("objectAtIndex:"), i);
    if (is(MSG(id)(item, sel("name")), "a")) a = MSG(id)(item, sel("value"));
    if (is(MSG(id)(item, sel("name")), "c")) c = MSG(id)(item, sel("value"));
  }
  id address = a ? join(string("https://"), a) : 0;
  if (!address || !https(address) || !codeOk(c)) return false;
  MSG(void, id, id)(defaults(), sel("setObject:forKey:"), address, string("address"));
  if (pair_) release(pair_);
  pair_ = MSG(id)(c, sel("copy"));
  sayC("a pairing code came: opening the page there");
  return true;
}
/* The URL of the first of a set of UIOpenURLContexts, or 0. */
static id firstLink(id contexts) {
  id one = contexts ? MSG(id)(contexts, sel("anyObject")) : 0;
  return one ? MSG(id)(one, sel("URL")) : 0;
}
/* UISceneDelegate scene:openURLContexts: — a pairing link while the app runs. */
static void linked(id self, SEL cmd, id scene, id contexts) {
  (void)self, (void)cmd, (void)scene;
  if (takeLink(firstLink(contexts))) open();
}
static void gave(void);
static void safety(bool on);
static bool yesFor(id body, const char *key, bool *value) {
  id v = MSG(id, id)(body, sel("objectForKey:"), string(key));
  if (!v || !MSG(bool, id)(v, sel("isKindOfClass:"), class("NSNumber"))) return false;
  *value = MSG(bool)(v, sel("boolValue"));
  return true;
}

/*
 * WKScriptMessageHandler userContentController:didReceiveScriptMessage: — the page gives the computer's address
 * (https://<computer>, typed the first time it opens, or in its Settings): kept, and the page opened again as if
 * from there. Or it asks for a haptic: {haptic: "<kind>"}; or says it has started ({started: true}) or is showing its
 * own notice that it couldn't ({failed: true}); or asks for its 3D scene off or back on ({safe: true | false}).
 * Anything else is let be.
 */
static void told(id self, SEL cmd, id controller, id message) {
  (void)self, (void)cmd, (void)controller;
  id body = MSG(id)(message, sel("body"));
  if (body && MSG(bool, id)(body, sel("isKindOfClass:"), class("NSDictionary"))) {
    id kind = MSG(id, id)(body, sel("objectForKey:"), string("haptic"));
    if (kind && MSG(bool, id)(kind, sel("isKindOfClass:"), class("NSString"))) haptic(kind);
    id files = MSG(id, id)(body, sel("objectForKey:"), string("files"));
    if (files && MSG(bool, id)(files, sel("isKindOfClass:"), class("NSDictionary"))) filesAsked(self, files);
    id line = MSG(id, id)(body, sel("objectForKey:"), string("log"));
    if (line && MSG(bool, id)(line, sel("isKindOfClass:"), class("NSString"))) say(join(string("page: "), line));
    if (MSG(id, id)(body, sel("objectForKey:"), string("beat"))) beatAt_ = now();
    if (MSG(id, id)(body, sel("objectForKey:"), string("net"))) net();
    bool v;
    if (yesFor(body, "started", &v) && v) begun();
    if (yesFor(body, "failed", &v) && v) gave();
    if (yesFor(body, "safe", &v)) safety(v);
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
  motionSent_++;
}

/* Reading, from now: as the app shows, and each time it comes back. The heading kept by the compass where it can. */
static void moving(id self) {
  id reader = (id)&OBJC_CLASS_$_CMMotionManager;
  if (!motion_) {
    motion_ = MSG(id)(MSG(id)(reader, sel("alloc")), sel("init"));
    MSG(void, double)(motion_, sel("setDeviceMotionUpdateInterval:"), 1.0 / 60);
  }
  if (!MSG(bool)(motion_, sel("isDeviceMotionAvailable"))) { sayC("motion: none on this phone"); return; }
  if (!MSG(bool)(motion_, sel("isDeviceMotionActive"))) {
    sayC("motion: reading the gyroscope, given to the page each frame");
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
  front_ = true;
  sayC("in front");
  if (started_ && motionOn_) moving(self);
  arm();
}

/* UISceneDelegate sceneDidEnterBackground: — the app went away: nothing read until it is back. */
static void away(id self, SEL cmd, id scene) {
  (void)self, (void)cmd, (void)scene;
  front_ = false;
  sayC("away");
  arm();
  if (frames_) MSG(void, bool)(frames_, sel("setPaused:"), true);
  if (motion_) MSG(void)(motion_, sel("stopDeviceMotionUpdates"));
}

/* UIWindowSceneDelegate scene:willConnectToSession:options: — the screen: a window holding the web view, the page in it. */
/* The app's version (CFBundleVersion), and a string Info.plist gives (or nothing). */
static id info(const char *key) {
  id v = MSG(id, id)(MSG(id)(class("NSBundle"), sel("mainBundle")), sel("objectForInfoDictionaryKey:"), string(key));
  return v && MSG(bool, id)(v, sel("isKindOfClass:"), class("NSString")) ? v : 0;
}
static id join(id a, id b) { return MSG(id, id)(a, sel("stringByAppendingString:"), b ? b : string("")); }

/* What the page is told before it runs: what the app was built for (devices.json, at the build: plain words only), and
   whether its 3D scene is off. */
static id foreword(void) {
  id js = string("window.PG_DEVICE={model:\"");
  js = join(join(js, info("PGModel")), string("\",system:\""));
  js = join(join(js, info("PGSystem")), string("\",tier:\""));
  js = join(join(js, info("PGTier")), string("\"};"));
  if (safe_) js = join(js, string("window.PG_SAFE=\"no-scene\";"));
  return js;
}

/* A web view for the page, in a process of its own (a fresh one each time: one that stopped or stuck stays behind),
   told what it was built for before the page runs, and taking the page's messages. */
static id webView(id self, Rect frame) {
  id configuration = make("WKWebViewConfiguration");
  id pool = make("WKProcessPool");
  MSG(void, id)(configuration, sel("setProcessPool:"), pool);
  release(pool);
  id content = MSG(id)(configuration, sel("userContentController"));
  /* The page's way to give the computer's address: window.webkit.messageHandlers.pocketgod.postMessage(address). */
  MSG(void, id, id)(content, sel("addScriptMessageHandler:name:"), self, string("pocketgod"));
  id script = MSG(id, id, long, bool)(MSG(id)(class("WKUserScript"), sel("alloc")), sel("initWithSource:injectionTime:forMainFrameOnly:"),
                                     foreword(), 0 /* WKUserScriptInjectionTimeAtDocumentStart */, true);
  MSG(void, id)(content, sel("addUserScript:"), script);
  release(script);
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
  return web;
}

static void connected(id self, SEL cmd, id scene, id session, id options) {
  (void)cmd, (void)session, (void)options;
  delegate_ = self;
  front_ = true;
  /* Its 3D scene off, if this version of the app turned it off before (safety, below). */
  id kept = MSG(id, id)(defaults(), sel("stringForKey:"), string("safe"));
  id ours = info("CFBundleVersion");
  safe_ = kept && ours && MSG(bool, id)(kept, sel("isEqualToString:"), ours);
  Rect frame = MSG(Rect)(MSG(id)(scene, sel("coordinateSpace")), sel("bounds"));
  id device = MSG(id)(class("UIDevice"), sel("currentDevice"));
  say(join(join(join(join(join(join(string("screen "), numberText(frame.width, 0)), string(" x ")), numberText(frame.height, 0)),
               string(" points, iOS ")), MSG(id)(device, sel("systemVersion"))), join(string(", app "), info("CFBundleVersion"))));
  id web = webView(self, frame);
  id holder = MSG(id, Rect)(MSG(id)(class("UIView"), sel("alloc")), sel("initWithFrame:"), frame);
  MSG(void, id)(holder, sel("setBackgroundColor:"), backdrop());
  MSG(void, unsigned long)(web, sel("setAutoresizingMask:"), 18 /* flexible width and height */);
  MSG(void, id)(holder, sel("addSubview:"), web);
  id controller = make("UIViewController");
  MSG(void, id)(controller, sel("setView:"), holder);
  release(holder);
  id window = MSG(id, id)(MSG(id)(class("UIWindow"), sel("alloc")), sel("initWithWindowScene:"), scene);
  MSG(void, long)(window, sel("setOverrideUserInterfaceStyle:"), 2);    /* (dark, always: the scene is by night, and the
                                                                            status bar's words light over it) */
  MSG(void, id)(window, sel("setBackgroundColor:"), backdrop());
  MSG(void, id)(window, sel("setRootViewController:"), controller);
  MSG(void)(window, sel("makeKeyAndVisible"));
  /* The window holds the rest. One made for the screen before, which the phone let go of while the app was away, goes. */
  release(web);
  release(controller);
  if (window_) release(window_);
  window_ = window;
  web_ = web;
  sayC("window shown, web view in it");
  makePanel();
  takeLink(firstLink(options ? MSG(id)(options, sel("URLContexts")) : 0));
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
  if (page) say(join(string(here ? "page asked for: let through " : "page asked for again: opened afresh "), host));
  else if (!here) say(join(string("a link, to Safari: "), host ? host : scheme));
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
  sayC("page under way (committed)");
}
/* WKNavigationDelegate: the page begun, loaded, or not loaded. */
static void loading(id self, SEL cmd, id webView, id navigation) {
  (void)self, (void)cmd, (void)webView, (void)navigation;
  sayC("page loading");
}
static void loaded(id self, SEL cmd, id webView, id navigation) {
  (void)self, (void)cmd, (void)webView, (void)navigation;
  sayC("page loaded");
}
static void unloaded(id self, SEL cmd, id webView, id navigation, id error) {
  (void)self, (void)cmd, (void)webView, (void)navigation;
  say(join(string("page didn't load: "), error ? MSG(id)(error, sel("localizedDescription")) : string("no reason given")));
}

/* The page asked for again, opened here again. */
static void reopen(id self, SEL cmd) {
  (void)self, (void)cmd;
  open();
}

/* When the page was last stopped (stopped, below): never, to begin with. */
static double stoppedAt_ = -1e9;

static void notice(void);
/*
 * WKNavigationDelegate webViewWebContentProcessDidTerminate: — the page was stopped. Before it had started (opening it
 * is what stopped it): again without its 3D scene, or, already without it, the app's own notice. After it had started
 * (as the phone may stop it while the app is away): opened again at once; stopped again within a minute, without its
 * 3D scene, or, already without it, after the minute is out.
 */
static void stopped(id self, SEL cmd, id webView) {
  (void)cmd;
  if (webView != web_) return;                    /* (one let go of already) */
  double since = now() - stoppedAt_;
  stoppedAt_ = now();
  sayC(started_ ? "web process stopped, after the page had started" : "web process stopped, before the page started");
  if (!started_) {
    reveal();
    if (!safe_) safety(true);
    else notice();
    return;
  }
  if (since < 60 && !safe_) {
    safety(true);
    return;
  }
  double wait = since < 60 ? 60 - since : 0.0;
  MSG(void, SEL, id, double)(self, sel("performSelector:withObject:afterDelay:"), sel("reopen"), (id)0, wait);
}

/* -- The page's start, watched ------------------------------------------------------------------------------------- */

/* A fresh web view in the old one's place: the old one, and the process it had, let go of. */
static void fresh(void) {
  if (!window_ || !delegate_ || !web_) return;
  id old = web_;
  id holder = MSG(id)(old, sel("superview"));
  if (!holder) holder = MSG(id)(MSG(id)(window_, sel("rootViewController")), sel("view"));
  id web = webView(delegate_, MSG(Rect)(holder, sel("bounds")));
  MSG(void, unsigned long)(web, sel("setAutoresizingMask:"), 18 /* flexible width and height */);
  MSG(void, id)(old, sel("setNavigationDelegate:"), (id)0);
  MSG(void, id)(old, sel("setUIDelegate:"), (id)0);
  MSG(void, id)(MSG(id)(MSG(id)(old, sel("configuration")), sel("userContentController")), sel("removeScriptMessageHandlerForName:"), string("pocketgod"));
  MSG(void, id)(holder, sel("addSubview:"), web);
  MSG(void)(old, sel("removeFromSuperview"));
  web_ = web;
  release(web);
  sayC("a fresh web view (a new web process)");
}

/* The app's own notice, when even the page without its 3D scene didn't start: a tap tries again. */
static void notice(void) {
  if (notice_ || !window_ || !delegate_) return;
  Rect b = MSG(Rect)(window_, sel("bounds"));
  Rect inside = {b.x + 32, b.y, b.width - 64, b.height};
  id label = MSG(id, Rect)(MSG(id)(class("UILabel"), sel("alloc")), sel("initWithFrame:"), inside);
  MSG(void, long)(label, sel("setNumberOfLines:"), 0);
  MSG(void, long)(label, sel("setTextAlignment:"), 1 /* NSTextAlignmentCenter */);
  MSG(void, id)(label, sel("setTextColor:"), MSG(id)(class("UIColor"), sel("labelColor")));
  MSG(void, id)(label, sel("setBackgroundColor:"), backdrop());
  MSG(void, id)(label, sel("setText:"), string("PocketGod's page didn't start on this phone, even without its 3D scene.\n\nTap to try again."));
  MSG(void, unsigned long)(label, sel("setAutoresizingMask:"), 18 /* flexible width and height */);
  MSG(void, bool)(label, sel("setUserInteractionEnabled:"), true);
  id tap = MSG(id, id, SEL)(MSG(id)(class("UITapGestureRecognizer"), sel("alloc")), sel("initWithTarget:action:"), delegate_, sel("retry"));
  MSG(void, id)(label, sel("addGestureRecognizer:"), tap);
  release(tap);
  if (panel_) MSG(void, id, id)(window_, sel("insertSubview:belowSubview:"), label, panel_);
  else MSG(void, id)(window_, sel("addSubview:"), label);
  notice_ = label;
  sayC("the app's own notice shown");
  reveal();
}
static void unnotice(void) {
  if (!notice_) return;
  MSG(void)(notice_, sel("removeFromSuperview"));
  release(notice_);
  notice_ = 0;
}

/* The watch over the page's start: 10 seconds while the app is in front, from each time it is opened. */
static void arm(void) {
  if (!delegate_) return;
  MSG(void, id, SEL, id)(class("NSObject"), sel("cancelPreviousPerformRequestsWithTarget:selector:object:"), delegate_, sel("watch"), (id)0);
  if (started_ || failed_ || !front_) return;
  MSG(void, SEL, id, double)(delegate_, sel("performSelector:withObject:afterDelay:"), sel("watch"), (id)0, 10.0);
}
/* Not started, and no word from the page: without its 3D scene, or, already without it, the app's own notice. */
static void watch(id self, SEL cmd) {
  (void)self, (void)cmd;
  if (started_ || failed_ || !front_) return;
  sayC("10 s and no word from the page that it started");
  reveal();
  if (!safe_) safety(true);
  else notice();
}
/* The page has started ({started: true}): nothing more to watch. */
static void begun(void) {
  started_ = true;
  sayC("page started");
  if (pair_ && web_) {
    id list = MSG(id)(class("NSMutableArray"), sel("array"));
    MSG(void, id)(list, sel("addObject:"), pair_);
    id data = MSG(id, id, unsigned long, id *)(class("NSJSONSerialization"), sel("dataWithJSONObject:options:error:"), list, 0, (id *)0);
    id json = data ? MSG(id, id, unsigned long)(MSG(id)(class("NSString"), sel("alloc")), sel("initWithData:encoding:"), data, 4) : 0;
    if (json) {
      id js = join(join(string("(function(a){window.pgPair&&pgPair(a[0])})("), json), string(")"));
      MSG(void, id, id)(web_, sel("evaluateJavaScript:completionHandler:"), js, (id)0);
      release(json);
    }
    release(pair_);
    pair_ = 0;
  }
  unnotice();
  arm();
  if (front_ && motionOn_ && delegate_) moving(delegate_);
}
/* The page shows its own notice ({failed: true}): it is answering, so the app leaves the choice to it. */
static void gave(void) {
  failed_ = true;
  sayC("page shows its own notice");
  reveal();
  arm();
}
/* Once more, in a fresh web view: the app's notice tapped, or the 3D scene turned off or on. (A message of the run
   loop's own, so that the web view a message or a stop came from isn't let go of while it is still speaking.) */
static void retry(id self, SEL cmd) {
  (void)self, (void)cmd;
  unnotice();
  fresh();
  open();
}
/* The 3D scene off (kept for this version of the app) or back on; the page opened again in a fresh web view. */
static void safety(bool on) {
  safe_ = on;
  if (on) {
    id ours = info("CFBundleVersion");
    MSG(void, id, id)(defaults(), sel("setObject:forKey:"), ours ? ours : string("-"), string("safe"));
  } else {
    MSG(void, id)(defaults(), sel("removeObjectForKey:"), string("safe"));
  }
  if (delegate_) MSG(void, SEL, id, double)(delegate_, sel("performSelector:withObject:afterDelay:"), sel("retry"), (id)0, 0.0);
}

/* The start log's keys, and its first line (a tap folds it). */
static void again(id self, SEL cmd) {
  sayC("tapped: open again");
  retry(self, cmd);
}
static void toggleScene(id self, SEL cmd) {
  (void)self, (void)cmd;
  sayC(safe_ ? "tapped: 3D scene on" : "tapped: 3D scene off");
  safety(!safe_);
  keys();
}
static void toggleMotion(id self, SEL cmd) {
  (void)cmd;
  motionOn_ = !motionOn_;
  sayC(motionOn_ ? "tapped: motion on" : "tapped: motion off");
  if (motionOn_) {
    if (started_ && front_) moving(self);
  } else {
    if (frames_) MSG(void, bool)(frames_, sel("setPaused:"), true);
    if (motion_) MSG(void)(motion_, sel("stopDeviceMotionUpdates"));
  }
  keys();
}
static void fold(id self, SEL cmd) {
  folded_ = !folded_;
  tick(self, cmd);
}



/* -- The phone's files --------------------------------------------------------------------------------------------- */

/*
 * The page asks, for agents on the computer, {files: {id, op, ...}}; the answer goes back to it as
 * pgFiles(id, answer). Paths are "<folder>/<path in it>": each folder the user let agents read, by its name, and
 * "Downloads". A folder is let in one of two ways (0.0.18): chosen in the Files app's own picker, kept as a bookmark
 * (in the app's settings) and opened for each request; or typed as a path, kept as it is, which opens only when iOS
 * lets the app open it (installed by TrollStore and built unsandboxed for it: devices.json's "trollstore"; else
 * only a folder in its own container). Writing goes only into Downloads, and nowhere else: PocketGod's own folder
 * in the Files app (On My iPhone > PocketGod > Downloads, the app's Documents shared by its Info.plist) until another
 * folder called Downloads is chosen or typed. A path is put together from its parts, none of them "..", and must
 * still be inside its folder once its links are followed.
 *
 *   grants           {read: [{name, path}], write: {name, path, own}, paths}: paths, whether a typed path outside
 *                    the app's own folders can open here
 *   grant {kind}     the Files picker, for a folder to read ("read") or the Downloads folder ("write"); with {path},
 *                    that folder, typed; {kind: "write", own: true}, back to PocketGod's own folder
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
static id fileManager(void);

/* PocketGod's own Downloads, in its folder in the Files app (On My iPhone > PocketGod), made when missing. */
static id ownDownloads(void) {
  id docs = MSG(id, unsigned long, unsigned long, id, bool, id *)(fileManager(), sel("URLForDirectory:inDomain:appropriateForURL:create:error:"), 9 /* documents */, 1 /* the user's */, (id)0, true, (id *)0);
  if (!docs) return 0;
  id url = MSG(id, id)(docs, sel("URLByAppendingPathComponent:"), string("Downloads"));
  MSG(bool, id, bool, id, id *)(fileManager(), sel("createDirectoryAtURL:withIntermediateDirectories:attributes:error:"), url, true, (id)0, (id *)0);
  return url;
}

/* Where agents write: the Downloads kept, or else PocketGod's own ({name, own}). */
static id writeFolder(void) {
  id w = writeKept();
  if (w) return w;
  id own = dict();
  put(own, "name", string("Downloads"));
  put(own, "own", yes(true));
  return own;
}

/* A kept folder, opened: its URL, with access started (stopped by done()), or nothing. Its bookmark, gone stale (the
   folder moved, say), is made again and kept. */
static id opened(id kept) {
  if (kept && MSG(id, id)(kept, sel("objectForKey:"), string("own"))) return ownDownloads();
  id typed = kept ? said(kept, "path") : 0;           /* (typed: opened as it is, when iOS lets the app) */
  if (typed) return MSG(id, id, bool)(class("NSURL"), sel("fileURLWithPath:isDirectory:"), typed, true);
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
  id w = writeFolder();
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
  id e = dict();                                       /* (Downloads is always there: PocketGod's own, at least) */
  put(e, "name", string("Downloads"));
  put(e, "dir", yes(true));
  MSG(void, id)(out, sel("addObject:"), e);
  id d = dict();
  put(d, "ok", yes(true));
  put(d, "entries", out);
  answer(ident, d);
}

/* Where a kept folder is, for the page to show: its path (a picked one's, from its bookmark, not opened). */
static id whereOf(id kept) {
  if (!kept) return 0;
  if (MSG(id, id)(kept, sel("objectForKey:"), string("own"))) return MSG(id)(ownDownloads(), sel("path"));
  id typed = said(kept, "path");
  if (typed) return typed;
  id data = MSG(id, id)(kept, sel("objectForKey:"), string("bookmark"));
  if (!data) return 0;
  bool stale = false;
  id url = MSG(id, id, unsigned long, id, bool *, id *)(class("NSURL"), sel("URLByResolvingBookmarkData:options:relativeToURL:bookmarkDataIsStale:error:"), data, 0, (id)0, &stale, (id *)0);
  return url ? MSG(id)(url, sel("path")) : 0;
}

/* Whether a typed path outside the app's own folders can open here: the app runs unsandboxed (TrollStore) when it
   may list /var/mobile. Asked once. */
static int paths_ = -1;
static bool pathsOpen(void) {
  if (paths_ < 0) paths_ = MSG(id, id, id *)(fileManager(), sel("contentsOfDirectoryAtPath:error:"), string("/var/mobile"), (id *)0) ? 1 : 0;
  return paths_ == 1;
}

/* A folder to read, kept under a name of its own among those kept: its name, or its name with a number after it. */
static id keepRead(id kept, id name) {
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
  return unique;
}

/* A folder typed as a path: kept when it is a folder the app may open (and, for writing, one called Downloads that
   it may write in). "~" is /var/mobile, the phone's own user's folder. */
static void grantPath(id ident, bool write, id typed) {
  id path = MSG(id, id)(typed, sel("stringByTrimmingCharactersInSet:"), MSG(id)(class("NSCharacterSet"), sel("whitespaceAndNewlineCharacterSet")));
  if (is(path, "~")) path = string("/var/mobile");
  else if (MSG(bool, id)(path, sel("hasPrefix:"), string("~/")))
    path = MSG(id, id)(string("/var/mobile/"), sel("stringByAppendingString:"), MSG(id, unsigned long)(path, sel("substringFromIndex:"), 2));
  if (!MSG(bool, id)(path, sel("hasPrefix:"), string("/"))) return refuse(ident, "A folder's path starts with /, like /var/mobile/Downloads.");
  path = MSG(id)(path, sel("stringByStandardizingPath"));
  id fm = fileManager();
  bool dir = false;
  bool there = MSG(bool, id, bool *)(fm, sel("fileExistsAtPath:isDirectory:"), path, &dir);
  id listed = there && dir ? MSG(id, id, id *)(fm, sel("contentsOfDirectoryAtPath:error:"), path, (id *)0) : 0;
  if (!listed) {
    id d = dict();
    put(d, "ok", yes(false));
    put(d, "pick", yes(!pathsOpen()));                 /* (the page offers the Files picker instead) */
    const char *why = !pathsOpen() ? "This install of PocketGod opens only folders chosen in Files: choose it there."
                    : there && !dir ? "That's a file, not a folder: " : there ? "PocketGod may not open " : "There's no folder at ";
    id words = string(why);
    if (pathsOpen()) words = MSG(id, id)(MSG(id, id)(words, sel("stringByAppendingString:"), path), sel("stringByAppendingString:"), string("."));
    put(d, "text", words);
    return answer(ident, d);
  }
  id name = MSG(id)(path, sel("lastPathComponent"));
  if (write && !is(name, "Downloads")) return refuse(ident, "That folder isn't called Downloads: agents may write only in one that is.");
  if (write && !MSG(bool, id)(fm, sel("isWritableFileAtPath:"), path)) return refuse(ident, "PocketGod may not write in that folder: iOS keeps it from changing anything there.");
  id kept = dict();
  put(kept, "path", path);
  id d = dict();
  put(d, "ok", yes(true));
  if (write) {
    put(kept, "name", string("Downloads"));
    MSG(void, id, id)(defaults(), sel("setObject:forKey:"), kept, string("files.write"));
    put(d, "name", string("Downloads"));
  } else {
    put(d, "name", keepRead(kept, name));
  }
  answer(ident, d);
}

/* The Files app's own picker, for a folder: iOS 14's (its Open button, inside the folder), else iOS 13's. */
static id folderPicker(void) {
  id types = 0, ut = class("UTType");
  id folder = ut ? MSG(id, id)(ut, sel("typeWithIdentifier:"), string("public.folder")) : 0;
  if (folder && MSG(bool, SEL)(class("UIDocumentPickerViewController"), sel("instancesRespondToSelector:"), sel("initForOpeningContentTypes:"))) {
    types = MSG(id, id)(class("NSArray"), sel("arrayWithObject:"), folder);
    return MSG(id, id)(MSG(id)(class("UIDocumentPickerViewController"), sel("alloc")), sel("initForOpeningContentTypes:"), types);
  }
  types = MSG(id, id)(class("NSArray"), sel("arrayWithObject:"), string("public.folder"));
  return MSG(id, id, unsigned long)(MSG(id)(class("UIDocumentPickerViewController"), sel("alloc")), sel("initWithDocumentTypes:inMode:"), types, 1 /* open */);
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
      id k = MSG(id, unsigned long)(all, sel("objectAtIndex:"), i);
      id e = dict();
      put(e, "name", MSG(id, id)(k, sel("objectForKey:"), string("name")));
      put(e, "path", whereOf(k));
      MSG(void, id)(read, sel("addObject:"), e);
    }
    put(d, "read", read);
    id w = writeFolder();
    id e = dict();
    put(e, "name", string("Downloads"));
    put(e, "path", whereOf(w));
    put(e, "own", yes(MSG(id, id)(w, sel("objectForKey:"), string("own")) != 0));
    put(d, "write", e);
    put(d, "paths", yes(pathsOpen()));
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
    bool write = is(said(ask, "kind"), "write");
    if (write && MSG(id, id)(ask, sel("objectForKey:"), string("own"))) {      /* (back to PocketGod's own folder) */
      MSG(void, id)(defaults(), sel("removeObjectForKey:"), string("files.write"));
      id d = dict();
      put(d, "ok", yes(true));
      put(d, "name", string("Downloads"));
      return answer(ident, d);
    }
    id typed = said(ask, "path");
    if (typed) return grantPath(ident, write, typed);
    if (pendingId_) refuse(pendingId_, "Another folder was asked for.");
    if (pendingId_) release(pendingId_);
    pendingId_ = MSG(id)(ident, sel("copy"));
    pendingKind_ = write ? 1 : 0;
    id picker = folderPicker();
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
    name = keepRead(kept, name);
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
  t0_ = now();
  Class delegate = objc_allocateClassPair(objc_getClass("UIResponder"), "PGAppDelegate", 0);
  class_addMethod(delegate, sel("application:didFinishLaunchingWithOptions:"), (IMP)launched, "B@:@@");
  class_addMethod(delegate, sel("applicationDidReceiveMemoryWarning:"), (IMP)lowMemory, "v@:@");
  conform(delegate, "UIApplicationDelegate");
  objc_registerClassPair(delegate);

  /* Named in the app's Info.plist (scripts/build-ipa.mjs) as its scenes' delegate; the web view's too. */
  Class scene = objc_allocateClassPair(objc_getClass("UIResponder"), "PGSceneDelegate", 0);
  class_addMethod(scene, sel("scene:willConnectToSession:options:"), (IMP)connected, "v@:@@@");
  class_addMethod(scene, sel("scene:openURLContexts:"), (IMP)linked, "v@:@@");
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
  class_addMethod(scene, sel("watch"), (IMP)watch, "v@:");
  class_addMethod(scene, sel("tick"), (IMP)tick, "v@:");
  class_addMethod(scene, sel("fold"), (IMP)fold, "v@:");
  class_addMethod(scene, sel("again"), (IMP)again, "v@:");
  class_addMethod(scene, sel("toggleScene"), (IMP)toggleScene, "v@:");
  class_addMethod(scene, sel("toggleMotion"), (IMP)toggleMotion, "v@:");
  class_addMethod(scene, sel("webView:didStartProvisionalNavigation:"), (IMP)loading, "v@:@@");
  class_addMethod(scene, sel("webView:didFinishNavigation:"), (IMP)loaded, "v@:@@");
  class_addMethod(scene, sel("webView:didFailNavigation:withError:"), (IMP)unloaded, "v@:@@@");
  class_addMethod(scene, sel("webView:didFailProvisionalNavigation:withError:"), (IMP)unloaded, "v@:@@@");
  class_addMethod(scene, sel("retry"), (IMP)retry, "v@:");
  conform(scene, "UIWindowSceneDelegate");
  conform(scene, "WKNavigationDelegate");
  conform(scene, "WKScriptMessageHandler");
  conform(scene, "WKUIDelegate");
  conform(scene, "UIDocumentPickerDelegate");
  objc_registerClassPair(scene);

  id name = MSG(id, const char *)(MSG(id)(class("NSString"), sel("alloc")), sel("initWithUTF8String:"), "PGAppDelegate");
  return UIApplicationMain(argc, argv, 0, name);
}
