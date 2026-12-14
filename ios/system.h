/*
 * What the iPhone app uses of iOS, declared by hand: the Objective-C runtime, UIKit's entry point, the web view's
 * class and the motion reader's. The app is built against these declarations and the stubs beside them (sdk/), with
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

/* -- WebKit -------------------------------------------------------------------------------------------------------- */

/* The web view's class, named outright, so that WebKit is loaded with the app. */
extern struct objc_class OBJC_CLASS_$_WKWebView;

/* -- CoreMotion ---------------------------------------------------------------------------------------------------- */

/* What reads how the phone is held (its gyroscope, with gravity), named outright so that CoreMotion is loaded too. */
extern struct objc_class OBJC_CLASS_$_CMMotionManager;

#endif
