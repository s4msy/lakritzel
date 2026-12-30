package app.lakritzel.kern;

/** Verwahrt das Token. Auf dem Handy verschlüsselt mit einem Schlüssel, der das Gerät nicht verlässt. */
public interface Tresor {
    /** Null, wenn keines da ist. */
    String lesen() throws Exception;

    /** Null löscht es. */
    void schreiben(String token) throws Exception;
}
