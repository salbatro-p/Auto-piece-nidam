package ma.autoparts.business;

import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

final class Words {
    private static final Map<String, String[]> TEXT = new HashMap<>();
    static {
        put("app", "AutoParts Business", "AutoParts Business", "AutoParts Business");
        put("demoNotice", "Demonstration data — not company stock", "Données de démonstration — pas le stock de l’entreprise", "بيانات تجريبية — ماشي مخزون الشركة");
        put("connect", "Connect to company", "Ouvrir l’entreprise", "فتح الشركة");
        put("server", "Company HTTPS address", "Adresse HTTPS de l’entreprise", "عنوان HTTPS ديال الشركة");
        put("connectionHint", "Connect to the shop’s Wi-Fi or its private network. You can open your downloaded catalogue without a connection.",
            "Connectez-vous au Wi-Fi du magasin ou à son réseau privé. Le catalogue téléchargé reste consultable sans connexion.",
            "اتّصل بشبكة Wi-Fi ديال المحل أو الشبكة الخاصة. الكتالوج المحفوظ كيبقى متاحاً حتى بلا اتصال.");
        put("https", "Enter a valid HTTPS company address.", "Saisissez une adresse HTTPS valide.", "دخل عنوان HTTPS صالح للشركة.");
        put("online", "Company", "Entreprise", "الشركة");
        put("offline", "Saved browsing", "Consultation hors connexion", "التصفح المحفوظ");
        put("offlineShort", "Offline", "Hors connexion", "بلا اتصال");
        put("saveShort", "Save copy", "Enregistrer", "حفظ نسخة");
        put("sync", "Download for offline use", "Télécharger hors connexion", "تحميل للتصفح بلا اتصال");
        put("settings", "Connection settings", "Connexion", "إعدادات الاتصال");
        put("retry", "Retry", "Réessayer", "إعادة المحاولة");
        put("signIn", "Sign in to the company before downloading.", "Connectez-vous à l’entreprise avant le téléchargement.", "دخل لحساب الشركة قبل التحميل.");
        put("password", "Company password", "Mot de passe de l’entreprise", "كلمة السر ديال الشركة");
        put("unlock", "Open saved browsing", "Ouvrir la copie enregistrée", "فتح التصفح المحفوظ");
        put("wrongPassword", "Password incorrect. Try again.", "Mot de passe incorrect. Réessayez.", "كلمة السر غير صحيحة. عاود المحاولة.");
        put("wait", "Too many attempts. Try again in five minutes.", "Trop de tentatives. Réessayez dans cinq minutes.", "محاولات كثيرة. عاود من بعد خمس دقايق.");
        put("photos", "Photographs", "Photographies", "الصور");
        put("failed", "The download could not finish. Your previous saved copy is available.",
            "Le téléchargement n’a pas abouti. La copie précédente reste disponible.", "التحميل ما كملش. النسخة المحفوظة السابقة باقية متاحة.");
        put("network", "Company connection unavailable. Retry or open saved browsing.",
            "Entreprise inaccessible. Réessayez ou ouvrez la copie hors connexion.", "الاتصال بالشركة غير متاح. عاود المحاولة أو افتح التصفح المحفوظ.");
        put("tls", "The company certificate could not be verified. Check the company address.",
            "Le certificat de l’entreprise ne peut pas être vérifié. Vérifiez l’adresse.", "ما قدرناش نتحققو من شهادة الشركة. تحقّق من العنوان.");
        put("saved", "Saved locally", "Enregistré sur ce téléphone", "محفوظ فهاد الهاتف");
        put("savedHint", "Recorded quantities and prices at the last download. Confirm sales and stock changes with the company server.",
            "Quantités et prix au dernier téléchargement. Confirmez les ventes et changements de stock avec le serveur.",
            "الكميات والأثمنة حسب آخر تحميل. تأكيد البيع وتغيير المخزون كيحتاج الاتصال بسيرفر الشركة.");
        put("empty", "Download your company records after signing in. The parts-type directory is available below.",
            "Téléchargez les données après connexion. Le répertoire des types de pièces est disponible ci-dessous.",
            "حمّل بيانات الشركة من بعد الدخول. دليل أنواع القطع متاح لتحت.");
        put("products", "Parts", "Pièces", "القطع");
        put("vehicles", "Vehicles", "Véhicules", "السيارات");
        put("receipts", "Receipts", "Reçus", "الوصولات");
        put("types", "Parts-type directory", "Types de marchandises", "دليل أنواع السلع");
        put("typeHint", "Product families. Company stock and vehicle compatibility require recorded references.",
            "Familles de produits. Le stock et la compatibilité nécessitent des références documentées.",
            "عائلات السلع. المخزون والتوافق مع السيارة كيحتاجو مراجع مسجّلة.");
        put("overview", "Overview", "Vue d’ensemble", "نظرة عامة");
        put("search", "Search reference, brand or name", "Référence, marque ou nom", "قلّب بالمرجع أو الماركة أو الاسم");
        put("matches", "Results", "Résultats", "النتائج");
        put("loading", "Reading saved records…", "Lecture des données enregistrées…", "كنقراو البيانات المحفوظة…");
        put("more", "Show more", "Afficher plus", "إظهار المزيد");
        put("noResults", "No matching saved records.", "Aucun résultat enregistré.", "ما كاين حتى سجل محفوظ مطابق.");
        put("savedUnavailable", "Saved records could not be read. Connect to the company and download a new copy.", "Lecture impossible. Connectez-vous à l’entreprise et téléchargez une nouvelle copie.", "ما قدرناش نقراو البيانات المحفوظة. اتّصل بالشركة وحمّل نسخة جديدة.");
        put("sku", "Reference", "Référence", "المرجع");
        put("brand", "Brand", "Marque", "الماركة");
        put("oem", "OEM", "OEM", "OEM");
        put("available", "Recorded available units", "Quantité disponible enregistrée", "الكمية المتاحة المسجّلة");
        put("reserved", "Reserved", "Réservé", "المحجوز");
        put("physical", "On hand", "Stock physique", "الموجود فعلياً");
        put("quarantine", "Quarantine", "Quarantaine", "قيد الفحص");
        put("price", "Recorded price", "Prix enregistré", "الثمن المسجّل");
        put("compatibility", "Recorded compatibility", "Compatibilité documentée", "التوافق المسجّل");
        put("unknownCompatibility", "Vehicle compatibility has no saved verification.", "Aucune compatibilité vérifiée enregistrée.", "ما كاينش توافق محقّق محفوظ.");
        put("missingName", "Translation unavailable", "Traduction indisponible", "الترجمة غير متاحة");
        put("missingPhoto", "No photograph saved", "Aucune photo enregistrée", "ما كايناش صورة محفوظة");
        put("savedPhoto", "Saved product photograph", "Photo du produit enregistrée", "صورة القطعة المحفوظة");
        put("total", "Total", "Total", "المجموع");
        put("subtotal", "Subtotal", "Sous-total", "المجموع قبل الضريبة");
        put("tax", "Tax", "Taxe", "الضريبة");
        put("taxIncluded", "Included tax", "Taxe incluse", "الضريبة المشمولة");
        put("returned", "Recorded returned units", "Retours enregistrés", "الكمية المرتجعة المسجّلة");
        put("receiptNotice", "Saved sale record. Accounting and legal invoice settings require local review.", "Vente enregistrée. La comptabilité et les mentions de facture exigent une validation locale.", "سجل بيع محفوظ. إعدادات المحاسبة وبيانات الفاتورة كتحتاج المراجعة المحلية.");
        put("cancel", "Cancel", "Annuler", "إلغاء");
        put("changeServer", "Changing the company clears this phone’s saved copy. Continue?",
            "Changer d’entreprise efface la copie enregistrée sur ce téléphone. Continuer ?",
            "تبديل الشركة كيحذف النسخة المحفوظة فهاد الهاتف. واش نكمّلو؟");
        put("clear", "Clear saved copy", "Effacer la copie", "حذف النسخة المحفوظة");
        put("clearConfirm", "Clear the downloaded records on this phone?", "Effacer les données téléchargées sur ce téléphone ?", "واش نحذفو البيانات المحمّلة فهاد الهاتف؟");
        put("print", "Print", "Imprimer", "طباعة");
        put("chooseFile", "Choose file", "Choisir un fichier", "اختيار ملف");
        put("downloaded", "Download complete", "Téléchargement terminé", "التحميل كمل");
        put("exported", "File saved", "Fichier enregistré", "تحفظ الملف");
        put("exportFailed", "File could not be saved. Retry; the Android export limit is 8 MB.", "Enregistrement impossible. Réessayez ; la limite Android est de 8 Mo.", "ما قدرناش نحفظو الملف. عاود المحاولة؛ الحد فـAndroid هو 8 ميغابايت.");
        put("taxWarning", "Tax settings were unconfigured for this sale.", "Fiscalité non configurée pour cette vente.", "إعدادات الضريبة ما كانتش محدّدة فهاد البيع.");
    }
    private static void put(String key, String en, String fr, String ar) { TEXT.put(key, new String[]{en, fr, ar}); }
    static String get(String key, String locale) {
        String[] values = TEXT.get(key);
        if (values == null) throw new IllegalArgumentException("Unknown application text");
        int index = locale.equals("ar") ? 2 : locale.equals("fr") ? 1 : 0;
        return values[index];
    }
    static Locale locale(String value) { return Locale.forLanguageTag(value.equals("ar") ? "ar-MA" : value.equals("fr") ? "fr-MA" : "en-GB"); }
    private Words() {}
}
