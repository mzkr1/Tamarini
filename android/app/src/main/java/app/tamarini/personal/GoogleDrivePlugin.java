package app.tamarini.personal;

import android.app.Activity;
import android.app.PendingIntent;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.GoogleAuthUtil;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.CommonStatusCodes;
import com.google.android.gms.common.api.Scope;
import java.util.Collections;

/**
 * Signs in to the user's Google account through Google Play services and hands
 * the page a short-lived access token for the Drive app-data folder, where the
 * page keeps its backup. Google matches this app by its package name and
 * signing certificate, so no client ID is stored in the app.
 */
@CapacitorPlugin(name = "GoogleDrive")
public class GoogleDrivePlugin extends Plugin {

    private static final String SCOPE = "https://www.googleapis.com/auth/drive.appdata";
    private ActivityResultLauncher<IntentSenderRequest> launcher;
    private PluginCall pending;

    @Override
    public void load() {
        launcher = getActivity().registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(), res -> {
            PluginCall c = pending;
            pending = null;
            if (c == null) return;
            if (res.getResultCode() != Activity.RESULT_OK || res.getData() == null) {
                c.reject("cancelled", "cancelled");
                return;
            }
            try {
                done(c, Identity.getAuthorizationClient(getActivity()).getAuthorizationResultFromIntent(res.getData()));
            } catch (Exception e) {
                fail(c, e);
            }
        });
    }

    /** Returns {token}. With interactive false it never shows a screen and rejects with "consent" instead. */
    @PluginMethod
    public void authorize(PluginCall call) {
        boolean interactive = Boolean.TRUE.equals(call.getBoolean("interactive", false));
        AuthorizationRequest req = AuthorizationRequest.builder()
            .setRequestedScopes(Collections.singletonList(new Scope(SCOPE)))
            .build();
        Identity.getAuthorizationClient(getActivity())
            .authorize(req)
            .addOnSuccessListener(r -> {
                if (!r.hasResolution()) { done(call, r); return; }
                PendingIntent pi = r.getPendingIntent();
                if (!interactive || pi == null) { call.reject("consent needed", "consent"); return; }
                if (pending != null) pending.reject("cancelled", "cancelled");
                pending = call;
                try {
                    launcher.launch(new IntentSenderRequest.Builder(pi.getIntentSender()).build());
                } catch (Exception e) {
                    pending = null;
                    fail(call, e);
                }
            })
            .addOnFailureListener(e -> fail(call, e));
    }

    /** Drops a token Drive refused, so the next authorize gets a fresh one. */
    @PluginMethod
    public void clearToken(PluginCall call) {
        String t = call.getString("token");
        getBridge().execute(() -> {
            try { if (t != null) GoogleAuthUtil.clearToken(getContext(), t); } catch (Exception ignored) {}
            call.resolve();
        });
    }

    private void done(PluginCall call, AuthorizationResult r) {
        String token = r.getAccessToken();
        if (token == null) { call.reject("no token", "auth"); return; }
        JSObject o = new JSObject();
        o.put("token", token);
        call.resolve(o);
    }

    private void fail(PluginCall call, Exception e) {
        String code = "auth";
        if (e instanceof ApiException) {
            int s = ((ApiException) e).getStatusCode();
            if (s == CommonStatusCodes.DEVELOPER_ERROR) code = "not_configured";
            else if (s == CommonStatusCodes.NETWORK_ERROR || s == CommonStatusCodes.TIMEOUT) code = "network";
            else if (s == CommonStatusCodes.CANCELED || s == 12501 || s == 16) code = "cancelled";
            else if (s == CommonStatusCodes.API_NOT_CONNECTED || s == CommonStatusCodes.SERVICE_DISABLED || s == 1 || s == 2 || s == 3 || s == 9) code = "no_play";
            JSObject d = new JSObject();
            d.put("status", s);
            call.reject(String.valueOf(e.getMessage()), code, e, d);
            return;
        }
        call.reject(String.valueOf(e.getMessage()), code, e);
    }
}
