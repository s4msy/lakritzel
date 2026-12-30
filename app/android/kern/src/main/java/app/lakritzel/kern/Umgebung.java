package app.lakritzel.kern;

import org.eclipse.jgit.lib.Config;
import org.eclipse.jgit.storage.file.FileBasedConfig;
import org.eclipse.jgit.util.FS;
import org.eclipse.jgit.util.SystemReader;

/** Hält JGit davon ab, nach Git-Einstellungen des Systems zu suchen. Auf Android gibt es keine. */
final class Umgebung extends SystemReader {
    private final SystemReader system;

    private Umgebung(SystemReader system) {
        this.system = system;
    }

    static synchronized void einrichten() {
        if (!(SystemReader.getInstance() instanceof Umgebung)) SystemReader.setInstance(new Umgebung(SystemReader.getInstance()));
    }

    private static FileBasedConfig leer(Config eltern, FS fs) {
        return new FileBasedConfig(eltern, null, fs) {
            @Override
            public void load() {}

            @Override
            public void save() {}

            @Override
            public boolean isOutdated() {
                return false;
            }
        };
    }

    @Override
    public FileBasedConfig openUserConfig(Config eltern, FS fs) {
        return leer(eltern, fs);
    }

    @Override
    public FileBasedConfig openSystemConfig(Config eltern, FS fs) {
        return leer(eltern, fs);
    }

    @Override
    public FileBasedConfig openJGitConfig(Config eltern, FS fs) {
        return leer(eltern, fs);
    }

    @Override
    public String getHostname() {
        return "geraet";
    }

    @Override
    public String getenv(String name) {
        return null;
    }

    @Override
    public String getProperty(String name) {
        return system.getProperty(name);
    }

    @Override
    public long getCurrentTime() {
        return System.currentTimeMillis();
    }

    @Override
    @SuppressWarnings("deprecation")
    public int getTimezone(long wann) {
        return system.getTimezone(wann);
    }
}
