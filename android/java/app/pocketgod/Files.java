package app.pocketgod;

import android.content.Context;
import android.content.Intent;
import android.content.UriPermission;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.Charset;
import java.nio.charset.CodingErrorAction;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/*
 * This phone's files, for agents on the computer, as on an iPhone (ios/app.c, "The phone's files"), 0.0.20:
 * PocketGod's own folder alone, kept in the app's own storage (files/PocketGod) and shown to the user as a place called
 * PocketGod in Android's Files app and file picker (Folder.java). Agents read all of it and write only in its
 * Downloads. The page asks {files: {id, op, ...}}; the answer goes back to it as pgFiles(id, answer). Paths are
 * "<folder>/<path in it>": "Downloads/..." or "PocketGod/..."; PocketGod's own listing leaves out its Downloads,
 * listed on its own.
 *
 *   grants           {downloads: {where}, folder: {where}}: where the user finds them
 *   list {path}      [{name, dir, size}]: "" gives the two folders
 *   read {path, max} {kind: "text", text} or {kind: "binary", size, type}
 *   write {path, text}  only under Downloads
 *   put {path, data, part, parts, size}
 *                    one part of a file of any kind, its bytes in base64 (0.0.24), only under Downloads: the parts
 *                    come in order, each added to the end of ".<name>.part" beside it (the first starts it afresh);
 *                    after the last the whole is checked against its size and put in its place (putPart)
 *
 * A path is put together from its parts, none of them "." or "..", and must still be inside its folder once its links
 * are followed (canonical paths); a file is written beside itself and then put in its place, so a link there is
 * replaced, never followed. Lists, reads and writes are done off the screen's own thread, one at a time. Before
 * 0.0.20 agents could also read folders picked in Android's folder picker (kept as files.read, each with Android's
 * permission to read it) and wrote in Download/PocketGod: those permissions are given back and the setting removed,
 * once.
 */
final class Files {
  static final String DOWNLOADS = "Downloads";
  static final String FOLDER = "PocketGod";
  static final Charset UTF8 = Charset.forName("UTF-8");

  final PocketGod app;
  final ExecutorService work = Executors.newSingleThreadExecutor();

  Files(PocketGod app) {
    this.app = app;
    forgetOld();
  }

  void close() {
    work.shutdownNow();
  }

  /* PocketGod's own folder (files/PocketGod in the app's storage), with its Downloads, made when missing. */
  static File folder(Context c) {
    File top = new File(c.getFilesDir(), FOLDER);
    new File(top, DOWNLOADS).mkdirs();
    return top;
  }

  /* The folders let in before 0.0.20: Android's permissions for them given back, and the setting removed. */
  void forgetOld() {
    if (!app.settings.contains("files.read")) return;
    for (UriPermission p : app.getContentResolver().getPersistedUriPermissions()) {
      try {
        app.getContentResolver().releasePersistableUriPermission(p.getUri(), Intent.FLAG_GRANT_READ_URI_PERMISSION);
      } catch (Exception e) {
        /* (Android had let it go already) */
      }
    }
    app.settings.edit().remove("files.read").apply();
  }

  static void put(JSONObject o, String key, Object value) {
    try {
      o.put(key, value);
    } catch (JSONException e) {
      /* (a key and a value always go in) */
    }
  }

  static JSONObject answer(boolean ok) {
    JSONObject o = new JSONObject();
    put(o, "ok", ok);
    return o;
  }

  static JSONObject refused(String why) {
    JSONObject o = answer(false);
    put(o, "text", why);
    return o;
  }

  static JSONObject entry(String name, boolean dir, long size) {
    JSONObject e = new JSONObject();
    put(e, "name", name);
    put(e, "dir", dir);
    put(e, "size", size);
    return e;
  }

  static JSONObject where(String words) {
    JSONObject w = new JSONObject();
    put(w, "where", words);
    return w;
  }

  /* One of the page's requests (on the screen's thread). */
  void ask(JSONObject a) {
    final String id = a.optString("id", "");
    final String op = a.optString("op", "");
    if (id.isEmpty()) return;
    if ("grants".equals(op)) {
      JSONObject o = answer(true);
      put(o, "downloads", where(FOLDER + " › " + DOWNLOADS));
      put(o, "folder", where("Its own place in Android's Files app"));
      app.answer(id, o);
      return;
    }
    final JSONObject asked = a;
    work.execute(new Runnable() {
      public void run() {
        JSONObject o;
        try {
          o = onPath(op, asked.optString("path", ""), asked);
        } catch (Exception e) {
          o = refused("It didn't work here: " + e.getMessage());
        }
        app.answer(id, o);
      }
    });
  }

  /* A path's parts, none empty ("\" taken for "/"). */
  static List<String> parts(String path) {
    List<String> out = new ArrayList<String>();
    for (String p : path.replace('\\', '/').split("/")) if (!p.isEmpty()) out.add(p);
    return out;
  }

  /* The file a path names inside root (parts from the second on; none "." or ".."), or null if it would lead outside:
     the nearest part of it that exists, its links followed, must be root or inside it. */
  static File inside(File root, List<String> parts) throws IOException {
    File f = root;
    for (int i = 1; i < parts.size(); i++) {
      String p = parts.get(i);
      if (p.equals(".") || p.equals("..")) return null;
      f = new File(f, p);
    }
    File near = f;
    while (near != null && !near.exists()) near = near.getParentFile();
    if (near == null) return null;
    String r = root.getCanonicalPath(), n = near.getCanonicalPath();
    if (!n.equals(r) && !n.startsWith(r + File.separator)) return null;
    return f;
  }

  /* list, read and write, on one path (off the screen's thread). */
  JSONObject onPath(String op, String path, JSONObject asked) throws IOException {
    List<String> parts = parts(path);
    if (parts.isEmpty()) {
      if (!"list".equals(op)) return refused("Name a file in Downloads or PocketGod.");
      JSONArray two = new JSONArray();
      two.put(entry(DOWNLOADS, true, 0));
      two.put(entry(FOLDER, true, 0));
      JSONObject o = answer(true);
      put(o, "entries", two);
      return o;
    }
    String first = parts.get(0);
    boolean writable = DOWNLOADS.equals(first);
    if (!writable && !FOLDER.equals(first)) return refused("No such folder here: agents see Downloads and PocketGod on this phone.");
    if (("write".equals(op) || "put".equals(op)) && !writable) return refused("Refused: agents may write only in Downloads on this phone.");
    File top = folder(app);
    File root = writable ? new File(top, DOWNLOADS) : top;
    File f = inside(root, parts);
    if (f == null) return refused("Refused: that path leads outside its folder.");
    if ("list".equals(op)) {
      File[] items = f.listFiles();
      if (items == null) return refused("It couldn't be listed (not a folder, or not there).");
      Arrays.sort(items);
      boolean atTop = parts.size() == 1;
      JSONArray out = new JSONArray();
      for (int i = 0; i < items.length && out.length() < 500; i++) {
        File x = items[i];
        if (x.getName().startsWith(".")) continue;
        if (!writable && atTop && DOWNLOADS.equals(x.getName())) continue;      // (listed on its own)
        out.put(entry(x.getName(), x.isDirectory(), x.isDirectory() ? 0 : x.length()));
      }
      JSONObject o = answer(true);
      put(o, "entries", out);
      return o;
    }
    if ("read".equals(op)) {
      if (!f.isFile()) return refused("No such file.");
      return read(new FileInputStream(f), f.length(), asked.optLong("max", 200000), f.getName());
    }
    if ("write".equals(op)) {
      File parent = f.getParentFile();
      if (parent == null || (!parent.isDirectory() && !parent.mkdirs())) return refused("It couldn't be written.");
      if (inside(root, parts) == null) return refused("Refused: that path leads outside its folder.");
      File writing = new File(parent, "." + f.getName() + ".writing");
      FileOutputStream out = new FileOutputStream(writing);
      try {
        out.write(asked.optString("text", "").getBytes(UTF8));
      } finally {
        out.close();
      }
      if (!writing.renameTo(f)) {
        writing.delete();
        return refused("It couldn't be written.");
      }
      Folder.changed(app, Folder.idOf(app, parent));
      JSONObject o = answer(true);
      put(o, "text", "Written on the phone: " + path);
      return o;
    }
    if ("put".equals(op)) {
      if (parts.size() < 2) return refused("Name a file in Downloads.");
      if (f.isDirectory()) return refused("A folder has that name there: it was left as it is.");
      File parent = f.getParentFile();
      if (parent == null || (!parent.isDirectory() && !parent.mkdirs())) return refused("It couldn't be written.");
      if (inside(root, parts) == null) return refused("Refused: that path leads outside its folder.");
      byte[] bytes;
      try {
        bytes = Base64.decode(asked.optString("data", ""), Base64.DEFAULT);
      } catch (IllegalArgumentException e) {
        return refused("That part didn't come whole (not base64).");
      }
      int part = asked.optInt("part", 0), count = Math.max(1, asked.optInt("parts", 1));
      Put p = putPart(f, path, bytes, part, count, asked.optLong("size", -1));
      if (p.ok && part + 1 >= count) Folder.changed(app, Folder.idOf(app, parent));
      JSONObject o = answer(p.ok);
      put(o, "text", p.text);
      return o;
    }
    return refused("Not something this phone does.");
  }

  /* What putting one part of a file did: whether it went, and what to say. */
  static final class Put {
    final boolean ok;
    final String text;

    Put(boolean ok, String text) {
      this.ok = ok;
      this.text = text;
    }
  }

  /* One part (0, 1, ... of parts) of a file sent from the computer, its bytes: added to the end of ".<name>.part"
     beside f (the first part starts it afresh); after the last, the whole is checked against size (when it is known)
     and put in f's place, replacing any file there. Anything gone wrong takes the partial file away. */
  static Put putPart(File f, String path, byte[] bytes, int part, int parts, long size) throws IOException {
    File partial = new File(f.getParentFile(), "." + f.getName() + ".part");
    if (part > 0 && !partial.isFile()) return new Put(false, "It couldn't be written.");
    FileOutputStream out = null;
    boolean ok = false;
    try {
      out = new FileOutputStream(partial, part > 0);
      out.write(bytes);
      ok = true;
    } catch (IOException e) {
      ok = false;
    } finally {
      if (out != null) {
        try {
          out.close();
        } catch (IOException e) {
          ok = false;
        }
      }
    }
    if (!ok) {
      partial.delete();
      return new Put(false, "It couldn't be written.");
    }
    if (part + 1 < parts) return new Put(true, "Part " + (part + 1) + " of " + parts + " on the phone.");
    long got = partial.length();
    if (size >= 0 && got != size) {
      partial.delete();
      return new Put(false, "It came short on the phone and was let go: send it again.");
    }
    if (f.isDirectory()) {
      partial.delete();
      return new Put(false, "A folder has that name there: it was left as it is.");
    }
    if (f.exists()) f.delete();
    if (!partial.renameTo(f)) {
      partial.delete();
      return new Put(false, "It couldn't be put in its place.");
    }
    return new Put(true, "Written on the phone: " + path + " (" + got + " bytes)");
  }

  /* -- Reading ------------------------------------------------------------------------------------------------------- */

  /* At most max bytes of a file: as text if it is UTF-8 text (cut at a whole character), else what it is. */
  static JSONObject read(InputStream in, long size, long max, String name) throws IOException {
    if (in == null) return refused("It couldn't be read.");
    if (max <= 0) max = 200000;
    ByteArrayOutputStream kept = new ByteArrayOutputStream();
    byte[] b = new byte[65536];
    long total = 0;
    boolean more = false;
    try {
      for (int n; (n = in.read(b)) > 0; ) {
        int keep = (int) Math.max(0, Math.min(n, max - total));
        kept.write(b, 0, keep);
        total += n;
        if (total > max) {
          more = true;
          break;
        }
      }
    } finally {
      in.close();
    }
    byte[] data = kept.toByteArray();
    JSONObject o = answer(true);
    put(o, "size", size > 0 ? size : total);
    boolean text = true;
    for (int i = 0; i < data.length && i < 8000; i++) {
      if (data[i] == 0) {
        text = false;
        break;
      }
    }
    int end = data.length;
    if (more) {
      int i = end - 1, back = 0;
      while (i >= 0 && back < 3 && (data[i] & 0xC0) == 0x80) {
        i--;
        back++;
      }
      if (i >= 0) {
        int lead = data[i] & 0xFF;
        int length = lead >= 0xF0 ? 4 : lead >= 0xE0 ? 3 : lead >= 0xC0 ? 2 : 1;
        if (i + length > end) end = i;
      }
    }
    String words = null;
    if (text) {
      try {
        words = UTF8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT)
            .decode(ByteBuffer.wrap(data, 0, end)).toString();
      } catch (CharacterCodingException e) {
        words = null;
      }
    }
    if (words != null) {
      put(o, "kind", "text");
      put(o, "text", more ? words + "\n(... the rest left out)" : words);
    } else {
      put(o, "kind", "binary");
      int dot = name.lastIndexOf('.');
      put(o, "type", dot < 0 ? "" : name.substring(dot + 1));
    }
    return o;
  }
}
