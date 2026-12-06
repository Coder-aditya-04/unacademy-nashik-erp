package in.kapedutech.erp;

import android.os.Bundle;
import android.view.WindowManager;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(KapPhonePlugin.class);
        super.onCreate(savedInstanceState);
        // No screenshots or screen recording of student and lead data
        // (Aditya, 6 Dec 2026). The app also shows blank in the recent-apps list.
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
    }
}
