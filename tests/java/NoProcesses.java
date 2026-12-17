package reference;

import java.security.Permission;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

/** Loaded before any test class, including upstream tests in their own Gradle forks. */
@SuppressWarnings("removal")
public final class NoProcesses extends SecurityManager {
    public static void premain(String options) {
        System.setSecurityManager(new NoProcesses());
    }

    @Override public void checkPermission(Permission permission) {}

    @Override public void checkExec(String command) {
        // Make even a probe on a background thread visible to the capture runner.
        try {
            Files.writeString(Path.of(System.getProperty("capture.dir"), "blocked-process"), command);
        } catch (IOException ex) {
            throw new AssertionError(ex);
        }
        throw new AssertionError("Unexpected subprocess in the UI harness: " + command);
    }
}
