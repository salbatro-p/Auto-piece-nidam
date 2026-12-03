package ma.autoparts.business;

import android.util.Base64;
import org.json.JSONObject;
import java.security.MessageDigest;
import java.security.SecureRandom;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;

final class OfflinePassword {
    private static final int ITERATIONS = 210000;
    private static byte[] derive(char[] password, byte[] salt, int iterations) throws Exception {
        PBEKeySpec spec = new PBEKeySpec(password, salt, iterations, 256);
        try { return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded(); }
        finally { spec.clearPassword(); }
    }
    static JSONObject create(char[] password) throws Exception {
        byte[] salt = new byte[24];
        new SecureRandom().nextBytes(salt);
        return new JSONObject().put("iterations", ITERATIONS)
            .put("salt", Base64.encodeToString(salt, Base64.NO_WRAP))
            .put("hash", Base64.encodeToString(derive(password, salt, ITERATIONS), Base64.NO_WRAP));
    }
    static boolean matches(char[] password, JSONObject proof) throws Exception {
        int iterations = proof.getInt("iterations");
        if (iterations < ITERATIONS || iterations > 1000000) return false;
        byte[] salt = Base64.decode(proof.getString("salt"), Base64.NO_WRAP);
        byte[] expected = Base64.decode(proof.getString("hash"), Base64.NO_WRAP);
        return MessageDigest.isEqual(expected, derive(password, salt, iterations));
    }
    private OfflinePassword() {}
}
