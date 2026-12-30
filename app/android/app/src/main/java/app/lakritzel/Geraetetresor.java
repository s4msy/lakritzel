package app.lakritzel;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import app.lakritzel.kern.Tresor;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Verschlüsselt das Token mit einem Schlüssel aus dem Schlüsselspeicher von Android. Den kann auch die App selbst nicht auslesen. */
final class Geraetetresor implements Tresor {
    private static final String SPEICHER = "AndroidKeyStore";
    private static final String NAME = "lakritzel-token";
    private static final String VERFAHREN = "AES/GCM/NoPadding";
    private static final int IV = 12;

    private final Path datei;

    Geraetetresor(Path datei) {
        this.datei = datei;
    }

    private static SecretKey schluessel(boolean neu) throws Exception {
        KeyStore s = KeyStore.getInstance(SPEICHER);
        s.load(null);
        if (s.getKey(NAME, null) instanceof SecretKey da) return da;
        if (!neu) return null;
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, SPEICHER);
        g.init(new KeyGenParameterSpec.Builder(NAME, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build());
        return g.generateKey();
    }

    @Override
    public synchronized String lesen() throws Exception {
        if (!Files.exists(datei)) return null;
        byte[] d = Files.readAllBytes(datei);
        SecretKey k = schluessel(false);
        if (k == null || d.length <= IV) return null;
        try {
            Cipher c = Cipher.getInstance(VERFAHREN);
            c.init(Cipher.DECRYPT_MODE, k, new GCMParameterSpec(128, d, 0, IV));
            return new String(c.doFinal(d, IV, d.length - IV), StandardCharsets.UTF_8);
        } catch (GeneralSecurityException e) {
            // Passt der Schlüssel nicht mehr, muss das Token neu eingegeben werden.
            return null;
        }
    }

    @Override
    public synchronized void schreiben(String token) throws Exception {
        if (token == null) {
            Files.deleteIfExists(datei);
            return;
        }
        Cipher c = Cipher.getInstance(VERFAHREN);
        c.init(Cipher.ENCRYPT_MODE, schluessel(true));
        byte[] geheim = c.doFinal(token.getBytes(StandardCharsets.UTF_8));
        byte[] alles = Arrays.copyOf(c.getIV(), IV + geheim.length);
        System.arraycopy(geheim, 0, alles, IV, geheim.length);
        Files.write(datei, alles);
    }
}
