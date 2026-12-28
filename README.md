# PACS Fertilizer Stock Manager

खाद की आवक, बिक्री और स्टॉक का ऑफलाइन ऐप (PWA)। लाइव: https://societypigdambar92411.github.io/PACS/

## यूज़र के लिए
1. लिंक Android Chrome में खोलें, मेनू से **Install app / Add to Home screen**।
2. **Google से लॉगिन करें** दबाएँ। शीट Drive में अपने आप बन जाती है।
3. नया फोन: उसी Google खाते से लॉगिन करते ही डेटा वापस आ जाता है।

Google लॉगिन एक घंटे चलता है। उसके बाद की एंट्री फोन में सेव होकर कतार में रहती हैं। ऐप अगली बार खुलने पर उन्हें खुद भेजने की कोशिश करता है, या ऊपर "बाकी, भेजें" दबाएँ।

## डेवलपर के लिए: Client ID (एक बार, सभी यूज़र्स के लिए वही)
1. https://console.cloud.google.com पर नया प्रोजेक्ट बनाएँ।
2. **APIs & Services → Library** में **Google Drive API** और **Google Sheets API** Enable करें।
3. **Google Auth Platform** में ऐप का नाम और ईमेल भरें, Audience: **External**। Data Access में केवल `.../auth/drive.file` जोड़ें।
4. **Clients → Create client → Web application**
   - Authorized JavaScript origins: `https://societypigdambar92411.github.io`
   - Authorized redirect URIs: `https://societypigdambar92411.github.io/PACS/` (आखिरी `/` ज़रूरी है)
5. **Audience → Publish app** करें, वरना केवल test users लॉगिन कर पाएँगे।
6. Client ID को `js/config.js` में डालें। Client secret कहीं न डालें।

कोई फाइल बदलें तो `sw.js` में `VERSION` बढ़ाएँ, तभी फोन में नया वर्जन पहुँचेगा।
