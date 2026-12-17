package app.pocketgod;

import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.os.CancellationSignal;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.provider.DocumentsContract.Root;
import android.provider.DocumentsProvider;
import android.webkit.MimeTypeMap;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.util.Locale;

/*
 * PocketGod's own folder, shown to the user (0.0.20) as a place called PocketGod in Android's Files app and file picker
 * (any app's Open or Save to), as an iPhone's Files app shows On My iPhone > PocketGod: the folder agents on the
 * computer read in full, with its Downloads, the one place they write (Files.java). There the user copies or saves
 * files into it, and makes, renames and removes files and folders in it; Android asks nothing, since the files are
 * PocketGod's own (files/PocketGod in its storage). The folder itself and its Downloads stay: neither is removed or
 * renamed.
 *
 * A document is named by its path from the app's files folder: "PocketGod", "PocketGod/Downloads/notes.txt". A name
 * with "/" in it, "." or "..", or a document that would lead outside PocketGod's folder once its links are followed,
 * is refused (as not found).
 */
public final class Folder extends DocumentsProvider {
  static final String AUTHORITY = "app.pocketgod.folder";
  static final String ROOT = Files.FOLDER;
  static final String DOWNLOADS = ROOT + "/" + Files.DOWNLOADS;
  static final String[] ROOT_COLUMNS = {Root.COLUMN_ROOT_ID, Root.COLUMN_FLAGS, Root.COLUMN_TITLE, Root.COLUMN_SUMMARY,
      Root.COLUMN_DOCUMENT_ID, Root.COLUMN_ICON, Root.COLUMN_AVAILABLE_BYTES};
  static final String[] DOCUMENT_COLUMNS = {Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME,
      Document.COLUMN_MIME_TYPE, Document.COLUMN_FLAGS, Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED};

  @Override
  public boolean onCreate() {
    Files.folder(getContext());
    return true;
  }

  /* A document's name, from its file. */
  static String idOf(Context c, File f) {
    String base = c.getFilesDir().getAbsolutePath() + File.separator;
    String path = f.getAbsolutePath();
    return path.startsWith(base) ? path.substring(base.length()) : ROOT;
  }

  /* Android's Files app and picker, told a folder of PocketGod's changed (one of the agents wrote in it, say). */
  static void changed(Context c, String folder) {
    c.getContentResolver().notifyChange(DocumentsContract.buildChildDocumentsUri(AUTHORITY, folder), null);
  }

  static String parentOf(String id) {
    int slash = id.lastIndexOf('/');
    return slash < 0 ? ROOT : id.substring(0, slash);
  }

  static boolean plainName(String name) {
    return name != null && !name.isEmpty() && name.indexOf('/') < 0 && !name.equals(".") && !name.equals("..");
  }

  /* The file a document names, if it is inside PocketGod's folder. */
  File fileOf(String id) throws FileNotFoundException {
    if (id == null || !(id.equals(ROOT) || id.startsWith(ROOT + "/"))) throw new FileNotFoundException(String.valueOf(id));
    for (String part : id.split("/")) if (!plainName(part)) throw new FileNotFoundException(id);
    Context c = getContext();
    File top = Files.folder(c);
    File f = new File(c.getFilesDir(), id);
    File near = f;
    while (near != null && !near.exists()) near = near.getParentFile();
    try {
      String t = top.getCanonicalPath(), n = near == null ? "" : near.getCanonicalPath();
      if (!n.equals(t) && !n.startsWith(t + File.separator)) throw new FileNotFoundException(id);
    } catch (IOException e) {
      throw new FileNotFoundException(id);
    }
    return f;
  }

  static String typeOf(String name) {
    int dot = name.lastIndexOf('.');
    String type = dot < 0 ? null : MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substring(dot + 1).toLowerCase(Locale.ROOT));
    return type != null ? type : "application/octet-stream";
  }

  void row(MatrixCursor c, File f, String id) {
    boolean dir = f.isDirectory();
    boolean stays = id.equals(ROOT) || id.equals(DOWNLOADS);
    int flags = dir ? Document.FLAG_DIR_SUPPORTS_CREATE : Document.FLAG_SUPPORTS_WRITE;
    if (!stays) flags |= Document.FLAG_SUPPORTS_DELETE | Document.FLAG_SUPPORTS_RENAME;
    MatrixCursor.RowBuilder r = c.newRow();
    r.add(Document.COLUMN_DOCUMENT_ID, id);
    r.add(Document.COLUMN_DISPLAY_NAME, f.getName());
    r.add(Document.COLUMN_MIME_TYPE, dir ? Document.MIME_TYPE_DIR : typeOf(f.getName()));
    r.add(Document.COLUMN_FLAGS, flags);
    r.add(Document.COLUMN_SIZE, dir ? null : f.length());
    r.add(Document.COLUMN_LAST_MODIFIED, f.lastModified());
  }

  @Override
  public Cursor queryRoots(String[] projection) {
    MatrixCursor c = new MatrixCursor(projection != null ? projection : ROOT_COLUMNS);
    Context context = getContext();
    MatrixCursor.RowBuilder r = c.newRow();
    r.add(Root.COLUMN_ROOT_ID, ROOT);
    r.add(Root.COLUMN_FLAGS, Root.FLAG_SUPPORTS_CREATE | Root.FLAG_LOCAL_ONLY | Root.FLAG_SUPPORTS_IS_CHILD);
    r.add(Root.COLUMN_TITLE, "PocketGod");
    r.add(Root.COLUMN_SUMMARY, "Read by agents on your computer");
    r.add(Root.COLUMN_DOCUMENT_ID, ROOT);
    r.add(Root.COLUMN_ICON, context.getApplicationInfo().icon);
    r.add(Root.COLUMN_AVAILABLE_BYTES, Files.folder(context).getFreeSpace());
    return c;
  }

  @Override
  public Cursor queryDocument(String id, String[] projection) throws FileNotFoundException {
    MatrixCursor c = new MatrixCursor(projection != null ? projection : DOCUMENT_COLUMNS);
    File f = fileOf(id);
    if (!f.exists()) throw new FileNotFoundException(id);
    row(c, f, id);
    return c;
  }

  @Override
  public Cursor queryChildDocuments(String parent, String[] projection, String sort) throws FileNotFoundException {
    MatrixCursor c = new MatrixCursor(projection != null ? projection : DOCUMENT_COLUMNS);
    File[] items = fileOf(parent).listFiles();
    if (items != null) {
      for (File f : items) if (!f.getName().startsWith(".")) row(c, f, parent + "/" + f.getName());
    }
    c.setNotificationUri(getContext().getContentResolver(), DocumentsContract.buildChildDocumentsUri(AUTHORITY, parent));
    return c;
  }

  @Override
  public ParcelFileDescriptor openDocument(final String id, String mode, CancellationSignal signal) throws FileNotFoundException {
    File f = fileOf(id);
    if (f.isDirectory()) throw new FileNotFoundException(id);
    int how = ParcelFileDescriptor.parseMode(mode);
    if (mode.indexOf('w') < 0) return ParcelFileDescriptor.open(f, how);
    try {
      return ParcelFileDescriptor.open(f, how, new Handler(Looper.getMainLooper()), new ParcelFileDescriptor.OnCloseListener() {
        public void onClose(IOException e) {
          changed(getContext(), parentOf(id));
        }
      });
    } catch (IOException e) {
      throw new FileNotFoundException(id);
    }
  }

  @Override
  public String createDocument(String parent, String type, String name) throws FileNotFoundException {
    File dir = fileOf(parent);
    if (!plainName(name) || !dir.isDirectory()) throw new FileNotFoundException(String.valueOf(name));
    File f = new File(dir, name);
    int dot = name.lastIndexOf('.');
    String stem = dot > 0 ? name.substring(0, dot) : name, tail = dot > 0 ? name.substring(dot) : "";
    for (int n = 2; f.exists() && n < 1000; n++) f = new File(dir, stem + " (" + n + ")" + tail);
    try {
      boolean made = Document.MIME_TYPE_DIR.equals(type) ? f.mkdir() : f.createNewFile();
      if (!made) throw new FileNotFoundException(name);
    } catch (IOException e) {
      throw new FileNotFoundException(name);
    }
    changed(getContext(), parent);
    return parent + "/" + f.getName();
  }

  @Override
  public String renameDocument(String id, String name) throws FileNotFoundException {
    if (id.equals(ROOT) || id.equals(DOWNLOADS) || !plainName(name)) throw new FileNotFoundException(id);
    File f = fileOf(id);
    File to = new File(f.getParentFile(), name);
    if (to.exists() || !f.renameTo(to)) throw new FileNotFoundException(name);
    changed(getContext(), parentOf(id));
    return parentOf(id) + "/" + name;
  }

  @Override
  public void deleteDocument(String id) throws FileNotFoundException {
    if (id.equals(ROOT) || id.equals(DOWNLOADS)) throw new FileNotFoundException(id);
    File f = fileOf(id);
    if (!remove(f)) throw new FileNotFoundException(id);
    changed(getContext(), parentOf(id));
  }

  /* A file, or a folder with all in it; a link is removed itself, never followed (the app's own folder may itself
     be reached through one: /data/user/0 is /data/data, so f is compared with its parent's real place). */
  static boolean remove(File f) {
    boolean link;
    try {
      File parent = f.getAbsoluteFile().getParentFile();
      link = parent == null || !f.getCanonicalPath().equals(new File(parent.getCanonicalPath(), f.getName()).getPath());
    } catch (IOException e) {
      link = true;
    }
    if (f.isDirectory() && !link) {
      File[] items = f.listFiles();
      if (items != null) for (File x : items) remove(x);
    }
    return f.delete();
  }

  @Override
  public boolean isChildDocument(String parent, String id) {
    return id.startsWith(parent + "/");
  }
}
