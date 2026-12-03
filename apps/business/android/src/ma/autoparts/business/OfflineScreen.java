package ma.autoparts.business;

import android.app.AlertDialog;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.text.Editable;
import android.text.TextWatcher;
import android.text.TextUtils;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;
import java.math.BigDecimal;
import java.text.NumberFormat;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

/** A view over a completed download. It has no path that posts a transaction. */
final class OfflineScreen extends LinearLayout {
    private final MainActivity host;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ExecutorService queries = Executors.newSingleThreadExecutor();
    private final AtomicInteger revision = new AtomicInteger();
    private final JSONArray types;
    private BusinessClock clock;
    private LinearLayout rows;
    private TextView count;
    private String kind = "products";
    private String query = "";
    private int limit = 100;
    private Runnable pending;
    private AlertDialog detailDialog;
    private List<JSONObject> lastRows;
    private String lastGeneration, lastKind, lastQuery;
    private int lastLimit;

    OfflineScreen(MainActivity host) {
        super(host);
        this.host = host;
        JSONArray loaded;
        try (java.io.InputStream input = host.getAssets().open("merchandise-types.json");
             java.io.ByteArrayOutputStream output = new java.io.ByteArrayOutputStream()) {
            byte[] bytes = new byte[8192];
            int length;
            while ((length = input.read(bytes)) != -1) output.write(bytes, 0, length);
            loaded = new JSONArray(output.toString("UTF-8"));
        } catch (Exception missing) { loaded = new JSONArray(); }
        types = loaded;
        try { clock = new BusinessClock(host); } catch (Exception unavailable) { clock = null; }
        if (host.snapshots().metadata() == null) kind = "types";
        setOrientation(VERTICAL);
        setBackgroundColor(MainActivity.IVORY);
        redraw();
    }
    private String word(String key) { return host.word(key); }
    private TextView label(String value, int size, boolean bold) { return host.text(value, size, bold); }
    private String number(long value) { return NumberFormat.getIntegerInstance(Words.locale(host.language())).format(value); }
    private String money(long minor) {
        NumberFormat format = NumberFormat.getCurrencyInstance(Words.locale(host.language()));
        format.setCurrency(java.util.Currency.getInstance("MAD"));
        return format.format(BigDecimal.valueOf(minor, 2));
    }
    private String date(String value) {
        try { return clock == null ? value : clock.format(value,host.language()); }
        catch (Exception invalid) { return value; }
    }
    void redraw() {
        if (detailDialog != null) { detailDialog.dismiss(); detailDialog = null; }
        revision.incrementAndGet();
        removeAllViews();
        setLayoutDirection(host.language().equals("ar") ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR);
        ScrollView scroll = new ScrollView(host);
        LinearLayout content = new LinearLayout(host);
        content.setOrientation(VERTICAL);
        content.setPadding(host.dp(16), host.dp(12), host.dp(16), host.dp(24));
        scroll.addView(content);
        addView(scroll, new LinearLayout.LayoutParams(-1, -1));
        JSONObject metadata = host.snapshots().metadata();
        content.addView(label(metadata == null ? word("offline") : metadata.optString("company"), 24, true));
        if (metadata != null && metadata.optBoolean("demo")) content.addView(label(word("demoNotice"),16,true));
        if (metadata != null) {
            content.addView(label(word("saved") + " · " + date(metadata.optString("savedAt")), 14, true));
            content.addView(label(word("savedHint"), 15, false));
        } else content.addView(label(word("empty"), 15, false));
        LinearLayout first = new LinearLayout(host), second = new LinearLayout(host);
        String[] kinds = metadata == null ? new String[]{"types"} : new String[]{"products", "vehicles", "receipts", "overview", "types"};
        for (int i = 0; i < kinds.length; i++) {
            String destination = kinds[i];
            Button button = host.button(word(destination), v -> { kind = destination; limit = 100; update(); });
            (i < 3 ? first : second).addView(button, new LinearLayout.LayoutParams(0, -2, 1));
        }
        content.addView(first);
        content.addView(second);
        EditText search = new EditText(host);
        search.setText(query);
        search.setHint(word("search"));
        search.setContentDescription(word("search"));
        search.setSingleLine(false);
        search.setMinHeight(host.dp(48));
        search.addTextChangedListener(new TextWatcher() {
            public void beforeTextChanged(CharSequence text, int start, int count, int after) {}
            public void onTextChanged(CharSequence text, int start, int before, int count) {
                query = text.toString();
                limit = 100;
                if (pending != null) ui.removeCallbacks(pending);
                pending = () -> update();
                ui.postDelayed(pending, 250);
            }
            public void afterTextChanged(Editable text) {}
        });
        content.addView(search);
        count = label("", 14, true);
        content.addView(count);
        rows = new LinearLayout(host);
        rows.setOrientation(VERTICAL);
        content.addView(rows);
        if (metadata != null) content.addView(host.button(word("clear"), v ->
            new AlertDialog.Builder(host).setMessage(word("clearConfirm")).setNegativeButton(word("cancel"), null)
                .setPositiveButton(word("clear"), (a, b) -> { host.clearSaved(); kind = "types"; redraw(); }).show()));
        update();
    }
    private void update() {
        final int current = revision.incrementAndGet();
        final String category = kind, text = query, language = host.language();
        final int amount = limit;
        final String generation = host.snapshots().generation();
        if (lastRows != null && generation.equals(lastGeneration) && category.equals(lastKind) && text.equals(lastQuery) && amount == lastLimit) {
            render(lastRows,category,amount,false);
            return;
        }
        count.setText(word("loading")); rows.setVisibility(View.INVISIBLE);
        queries.execute(() -> {
            List<JSONObject> result = new ArrayList<>();
            boolean readFailed = false;
            try {
                if (category.equals("types")) {
                    String normalized = SnapshotStore.normalized(text);
                    for (int i = 0; i < types.length() && result.size() < amount; i++) {
                        JSONObject item = types.getJSONObject(i);
                        if (SnapshotStore.normalized(SnapshotStore.searchText(item, "types")).contains(normalized)) result.add(item);
                    }
                } else result = host.snapshots().find(category, text, amount);
            } catch (Exception unavailable) { result.clear(); readFailed = true; }
            List<JSONObject> selected = result;
            final boolean failed = readFailed;
            ui.post(() -> {
                if (revision.get() != current || !language.equals(host.language())) return;
                if (!failed) {lastRows=selected;lastGeneration=generation;lastKind=category;lastQuery=text;lastLimit=amount;}
                render(selected,category,amount,failed);
            });
        });
    }
    private void render(List<JSONObject> selected,String category,int amount,boolean failed) {
        rows.removeAllViews(); rows.setVisibility(View.VISIBLE);
        count.setText(word(category) + " · " + number(selected.size()));
        if (category.equals("types")) rows.addView(label(word("typeHint"),15,false));
        if (failed) rows.addView(label(word("savedUnavailable"),16,false));
        else if (selected.isEmpty()) rows.addView(label(word("noResults"),16,false));
        for (JSONObject item : selected) rows.addView(card(item,category));
        if (selected.size() == amount) rows.addView(host.button(word("more"),v -> {limit+=100;update();}));
    }
    private String name(JSONObject item) {
        JSONObject names = item.optJSONObject("names");
        String value = names == null ? "" : names.optString(host.language());
        return value.trim().isEmpty() ? word("missingName") : value;
    }
    private LinearLayout box() {
        LinearLayout card = new LinearLayout(host);
        card.setOrientation(VERTICAL);
        card.setPadding(host.dp(14), host.dp(12), host.dp(14), host.dp(12));
        GradientDrawable background = new GradientDrawable();
        background.setColor(Color.rgb(255, 253, 247));
        background.setCornerRadius(host.dp(14));
        background.setStroke(host.dp(1), MainActivity.LINE);
        card.setBackground(background);
        LinearLayout.LayoutParams layout = new LinearLayout.LayoutParams(-1, -2);
        layout.topMargin = host.dp(10);
        card.setLayoutParams(layout);
        return card;
    }
    private TextView reference(String value) {
        TextView field = label(value, 15, true);
        field.setTextDirection(View.TEXT_DIRECTION_LTR);
        field.setTypeface(Typeface.MONOSPACE);
        return field;
    }
    private LinearLayout card(JSONObject item, String category) {
        LinearLayout card = box();
        String title = name(item);
        if (category.equals("vehicles")) title = vehicle(item);
        if (category.equals("receipts")) title = date(item.optString("createdAt")) + " · " + money(item.optLong("totalMinor"));
        if (category.equals("overview")) {
            for (String[] field : new String[][]{{"physical","onHand"},{"available","available"},{"reserved","reserved"},{"quarantine","quarantine"}})
                card.addView(label(word(field[0]) + " · " + number(item.optLong(field[1])), 18, true));
            return card;
        }
        TextView heading = label(title, 18, true);
        heading.setMaxLines(2);
        heading.setEllipsize(TextUtils.TruncateAt.END);
        card.addView(heading);
        if (category.equals("products")) {
            card.addView(reference(item.optString("sku")));
            card.addView(label(item.optString("brand"), 15, false));
            if (item.has("priceMinor")) card.addView(label(money(item.optLong("priceMinor")), 17, true));
            long available = 0;
            JSONArray stock = item.optJSONArray("stock");
            if (stock != null) for (int i = 0; i < stock.length(); i++) available += stock.optJSONObject(i).optLong("available");
            card.addView(label(word("available") + " · " + number(available), 14, false));
        } else if (category.equals("receipts")) card.addView(reference(item.optString("id")));
        else if (category.equals("types")) card.addView(reference(item.optString("code")));
        card.setFocusable(true);
        card.setClickable(true);
        card.setContentDescription(title + " " + item.optString("sku", item.optString("id")));
        card.setOnClickListener(v -> details(item, category));
        return card;
    }
    private String vehicle(JSONObject item) {
        return item.optString("make") + " " + item.optString("model") + " · " + item.optString("generation") + " · "
            + item.optString("yearFrom") + "–" + item.optString("yearTo") + " · " + item.optString("engine");
    }
    private void details(JSONObject item, String category) {
        LinearLayout content = box();
        content.setPadding(host.dp(18), host.dp(8), host.dp(18), host.dp(20));
        ScrollView scroll = new ScrollView(host);
        scroll.addView(content);
        if (category.equals("products") || category.equals("types")) {
            content.addView(label(name(item), 22, true));
            content.addView(reference(item.optString("sku", item.optString("code"))));
            if (category.equals("products")) productDetails(content, item);
            else content.addView(label(word("typeHint"), 16, false));
        } else if (category.equals("vehicles")) content.addView(label(vehicle(item), 21, true));
        else receiptDetails(content, item);
        detailDialog = new AlertDialog.Builder(host).setView(scroll).setPositiveButton(word("online"), (a, b) -> host.showOnline())
            .setNegativeButton(word("cancel"), null).show();
    }
    private void productDetails(LinearLayout content, JSONObject item) {
        for (String[] field : new String[][]{{"brand","brand"},{"oem","oem"},{"sku","manufacturerPartNo"}}) {
            String value = item.optString(field[1]);
            if (!value.isEmpty()) { content.addView(label(word(field[0]), 13, false)); content.addView(reference(value)); }
        }
        JSONObject descriptions = item.optJSONObject("descriptions");
        if (descriptions != null && !descriptions.optString(host.language()).isEmpty())
            content.addView(label(descriptions.optString(host.language()), 17, false));
        if (item.has("priceMinor")) content.addView(label(word("price") + " · " + money(item.optLong("priceMinor")), 19, true));
        JSONArray stock = item.optJSONArray("stock");
        if (stock != null) for (int i = 0; i < stock.length(); i++) {
            JSONObject location = stock.optJSONObject(i);
            content.addView(label(location.optString("warehouseName"), 18, true));
            for (String[] field : new String[][]{{"physical","onHand"},{"available","available"},{"reserved","reserved"},{"quarantine","quarantine"}})
                content.addView(label(word(field[0]) + " · " + number(location.optLong(field[1])), 16, false));
        }
        content.addView(label(word("compatibility"), 19, true));
        boolean verified = false;
        JSONArray fitments = item.optJSONArray("fitments");
        if (fitments != null) for (int i = 0; i < fitments.length(); i++) {
            JSONObject fitment = fitments.optJSONObject(i);
            if (fitment.optString("status").equals("VERIFIED")) {
                verified = true;
                content.addView(label(vehicle(fitment), 16, false));
                if (!fitment.optString("qualifiers").isEmpty()) content.addView(label(fitment.optString("qualifiers"), 15, false));
            }
        }
        if (!verified) content.addView(label(word("unknownCompatibility"), 16, false));
        TextView photoStatus = label(word("missingPhoto"), 14, false);
        ImageView photo = new ImageView(host);
        photo.setAdjustViewBounds(true);
        photo.setMaxHeight(host.dp(280));
        photo.setContentDescription(word("savedPhoto"));
        content.addView(photoStatus);
        content.addView(photo);
        String id = item.optString("mediaId");
        JSONObject metadata = host.snapshots().metadata();
        if (!id.isEmpty() && metadata != null && metadata.optJSONObject("photos") != null
            && metadata.optJSONObject("photos").optLong(id, 0) > System.currentTimeMillis()) {
            queries.execute(() -> {
                try {
                    byte[] bytes = host.snapshots().get("photo:" + id, 0);
                    if (bytes == null) return;
                    Bitmap bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
                    ui.post(() -> {
                        if (bitmap != null) {
                            photo.setImageBitmap(bitmap);
                            JSONObject credits = metadata.optJSONObject("photoAttributions");
                            String credit = credits == null ? "" : credits.optString(id);
                            photoStatus.setText(word("savedPhoto") + (credit.isEmpty() ? "" : " · " + credit));
                        }
                    });
                } catch (Exception ignored) {}
            });
        }
    }
    private void receiptDetails(LinearLayout content, JSONObject item) {
        JSONObject metadata=host.snapshots().metadata();
        if (metadata != null && metadata.optBoolean("demo")) content.addView(label(word("demoNotice"),16,true));
        content.addView(label(item.optString("companyName"), 21, true));
        content.addView(reference(item.optString("id")));
        content.addView(label(date(item.optString("createdAt")), 16, false));
        JSONArray lines = item.optJSONArray("lines");
        if (lines != null) for (int i = 0; i < lines.length(); i++) {
            JSONObject line = lines.optJSONObject(i);
            content.addView(reference(line.optString("sku")));
            content.addView(label(name(line), 17, false));
            content.addView(label(number(line.optLong("quantity")) + " × " + money(line.optLong("priceMinor")), 16, false));
            if (line.optLong("returned") > 0) content.addView(label(word("returned") + " · " + number(line.optLong("returned")), 15, false));
        }
        if (item.optBoolean("taxConfigured")) {
            content.addView(label(word("subtotal") + " · " + money(item.optLong("subtotalMinor")), 17, false));
            content.addView(label(word(item.optBoolean("taxInclusive") ? "taxIncluded" : "tax") + " · " + money(item.optLong("taxMinor")), 17, false));
        }
        content.addView(label(word("total") + " · " + money(item.optLong("totalMinor")), 23, true));
        if (!item.optBoolean("taxConfigured")) content.addView(label(word("taxWarning"), 15, false));
        content.addView(label(word("receiptNotice"), 14, false));
    }
    void hideDetails() {
        if (detailDialog != null) { detailDialog.dismiss(); detailDialog = null; }
    }
    void close() {
        hideDetails();
        lastRows = null;
        revision.incrementAndGet();
        if (pending != null) ui.removeCallbacks(pending);
        queries.shutdownNow();
    }
}
