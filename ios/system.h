/*
 * What the iPhone app uses of iOS, declared by hand: the Objective-C runtime, UIKit's entry point, the web view's
 * class and the motion reader's, and (0.0.25) the barometer's, the location manager's and the notification center's. The app is built against these declarations and the stubs beside them (sdk/), with
 * an open-source compiler and linker, and they are found on the phone when it starts: Apple's SDK is never needed (see
 * scripts/build-ipa.mjs).
 * Made as the author's earlier iPhone app's are, less what was that app's own.
 */
#ifndef PG_SYSTEM_H
#define PG_SYSTEM_H

#include <stdbool.h>
#include <stdint.h>

/* -- The Objective-C runtime (libobjc) ----------------------------------------------------------------------------- */

typedef struct objc_object *id;
typedef struct objc_selector *SEL;
typedef struct objc_class *Class;
typedef struct objc_protocol Protocol;
typedef void (*IMP)(void);

extern Class objc_getClass(const char *name);
extern Protocol *objc_getProtocol(const char *name);
extern SEL sel_registerName(const char *name);
extern Class objc_allocateClassPair(Class superclass, const char *name, unsigned long extraBytes);
extern void objc_registerClassPair(Class cls);
extern bool class_addMethod(Class cls, SEL name, IMP imp, const char *types);
extern bool class_addProtocol(Class cls, Protocol *protocol);
/* Sent with the type of each message: on 64-bit ARM a message is no variadic call. See MSG in app.c. */
extern void objc_msgSend(void);

/* -- UIKit --------------------------------------------------------------------------------------------------------- */

extern int UIApplicationMain(int argc, char *argv[], id principalClassName, id delegateClassName);

/* CGRect: an origin and a size, in points. */
typedef struct {
  double x, y, width, height;
} Rect;

/* -- This phone's network interfaces (libSystem), as Darwin lays them out: whether it has a Tailscale address -------- */

struct sockaddr {
  uint8_t sa_len;
  uint8_t sa_family;               /* (AF_INET 2: an IPv4 address at byte 4; AF_INET6 30: an IPv6 one at byte 8) */
  char sa_data[14];
};
struct ifaddrs {
  struct ifaddrs *ifa_next;
  char *ifa_name;
  unsigned int ifa_flags;          /* (IFF_UP 0x1) */
  struct sockaddr *ifa_addr;
  struct sockaddr *ifa_netmask;
  struct sockaddr *ifa_dstaddr;
  void *ifa_data;
};
extern int getifaddrs(struct ifaddrs **list);
extern void freeifaddrs(struct ifaddrs *list);
/* (0.0.26) An address as text (arpa/inet.h: socklen_t is a 32-bit unsigned number). */
extern const char *inet_ntop(int family, const void *address, char *text, uint32_t size);

/* -- Frameworks loaded when first asked for (dlfcn.h): CoreBluetooth, CoreNFC, CoreTelephony, SystemConfiguration ---- */

#define RTLD_LAZY 0x1
#define RTLD_DEFAULT ((void *)-2)
extern void *dlopen(const char *path, int mode);
extern void *dlsym(void *handle, const char *symbol);

/* -- WebKit -------------------------------------------------------------------------------------------------------- */

/* The web view's class, named outright, so that WebKit is loaded with the app. */
extern struct objc_class OBJC_CLASS_$_WKWebView;

/* -- CoreMotion ---------------------------------------------------------------------------------------------------- */

/* What reads how the phone is held (its gyroscope, with gravity), named outright so that CoreMotion is loaded too; and
   its barometer (0.0.25: the agents' phone_sensors). */
extern struct objc_class OBJC_CLASS_$_CMMotionManager;
extern struct objc_class OBJC_CLASS_$_CMAltimeter;

/* -- CoreLocation and UserNotifications (0.0.25: where the phone is, its compass; a notification) -------------------- */

extern struct objc_class OBJC_CLASS_$_CLLocationManager;
extern struct objc_class OBJC_CLASS_$_UNUserNotificationCenter;

/* -- Blocks, and the phone's own name for its model (libSystem) -------------------------------------------------- */

/* What a block that captures nothing is made of (app.c's GLOBAL_BLOCK): the runtime's class for one. */
extern void *_NSConcreteGlobalBlock[32];
/* hw.machine: the phone's model, as iOS names it (iPhone13,2 is an iPhone 12). */
extern int sysctlbyname(const char *name, void *value, unsigned long *size, void *newValue, unsigned long newSize);

#endif
