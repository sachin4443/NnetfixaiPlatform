import type { PortalLanguage } from './languages'

/**
 * Words of the portal shell (menus, header, settings, profile, help panel) in
 * each portal language. Screens not listed here stay in English.
 * Hinglish keeps menu names in English (as people say them) and translates the sentences.
 */

type Entry = { hi: string; ta: string; hinglish?: string }

// Sidebar groups and menus of the organisation portal, and the Root console tabs.
export const MENU_TEXT: Record<string, Entry> = {
  // groups
  'Command center': { hi: 'कमांड सेंटर', ta: 'கட்டளை மையம்' },
  'Legal operations': { hi: 'कानूनी कार्य', ta: 'சட்டப் பணிகள்' },
  'Tax intelligence': { hi: 'टैक्स इंटेलिजेंस', ta: 'வரி நுண்ணறிவு' },
  'Document & evidence': { hi: 'दस्तावेज़ और साक्ष्य', ta: 'ஆவணங்கள் & சான்றுகள்' },
  'RAG workspace': { hi: 'RAG वर्कस्पेस', ta: 'RAG பணியிடம்' },
  'AI reasoning': { hi: 'AI विश्लेषण', ta: 'AI பகுப்பாய்வு' },
  'Entity management': { hi: 'संस्था प्रबंधन', ta: 'நிறுவன மேலாண்மை' },
  People: { hi: 'लोग', ta: 'பணியாளர்கள்' },
  'Property intelligence': { hi: 'प्रॉपर्टी इंटेलिजेंस', ta: 'சொத்து நுண்ணறிவு' },
  'Data & integrations': { hi: 'डेटा और इंटीग्रेशन', ta: 'தரவு & இணைப்புகள்' },
  Administration: { hi: 'प्रशासन', ta: 'நிர்வாகம்' },
  // command center
  Home: { hi: 'होम', ta: 'முகப்பு' },
  'Executive dashboard': { hi: 'कार्यकारी डैशबोर्ड', ta: 'நிர்வாக டாஷ்போர்டு' },
  'AI chief of staff': { hi: 'AI चीफ़ ऑफ़ स्टाफ़', ta: 'AI தலைமை உதவியாளர்' },
  'Alerts & deadlines': { hi: 'अलर्ट और समय-सीमा', ta: 'எச்சரிக்கைகள் & காலக்கெடு' },
  'Decision intelligence': { hi: 'निर्णय सहायता', ta: 'முடிவு நுண்ணறிவு' },
  // legal
  'Case management': { hi: 'केस प्रबंधन', ta: 'வழக்கு மேலாண்மை' },
  'Advocate workspace': { hi: 'अधिवक्ता वर्कस्पेस', ta: 'வழக்கறிஞர் பணியிடம்' },
  'Client portal': { hi: 'क्लाइंट पोर्टल', ta: 'வாடிக்கையாளர் போர்டல்' },
  'Legal research': { hi: 'कानूनी शोध', ta: 'சட்ட ஆய்வு' },
  'Drafting studio': { hi: 'ड्राफ्टिंग स्टूडियो', ta: 'வரைவு ஸ்டுடியோ' },
  // tax
  'GST intelligence': { hi: 'GST इंटेलिजेंस', ta: 'GST நுண்ணறிவு' },
  'Income tax intelligence': { hi: 'आयकर इंटेलिजेंस', ta: 'வருமான வரி நுண்ணறிவு' },
  'Financial intelligence': { hi: 'वित्तीय इंटेलिजेंस', ta: 'நிதி நுண்ணறிவு' },
  // documents
  'Document intelligence': { hi: 'दस्तावेज़ इंटेलिजेंस', ta: 'ஆவண நுண்ணறிவு' },
  'OCR & extraction': { hi: 'OCR और डेटा निकालना', ta: 'OCR & தரவு பிரித்தெடுத்தல்' },
  'Evidence matrix': { hi: 'साक्ष्य मैट्रिक्स', ta: 'சான்று அட்டவணை' },
  'Contradiction analysis': { hi: 'विरोधाभास विश्लेषण', ta: 'முரண்பாடு பகுப்பாய்வு' },
  Chronology: { hi: 'घटनाक्रम', ta: 'கால வரிசை' },
  'Limitation & deadlines': { hi: 'परिसीमा और समय-सीमा', ta: 'கால வரம்பு & காலக்கெடு' },
  'RAG knowledge base': { hi: 'RAG ज्ञान भंडार', ta: 'RAG அறிவுக் களஞ்சியம்' },
  // AI reasoning
  'Adversarial AI': { hi: 'विरोधी पक्ष AI', ta: 'எதிர்தரப்பு AI' },
  'Risk intelligence': { hi: 'जोखिम इंटेलिजेंस', ta: 'அபாய நுண்ணறிவு' },
  'Legal knowledge graph': { hi: 'कानूनी ज्ञान ग्राफ़', ta: 'சட்ட அறிவு வரைபடம்' },
  'Citation verification': { hi: 'उद्धरण सत्यापन', ta: 'மேற்கோள் சரிபார்ப்பு' },
  // entities & people
  'Organisation master': { hi: 'संगठन मास्टर', ta: 'நிறுவன முதன்மைப் பதிவு' },
  'Organisation report': { hi: 'संगठन रिपोर्ट', ta: 'நிறுவன அறிக்கை' },
  'Company groups': { hi: 'कंपनी ग्रुप', ta: 'நிறுவனக் குழுக்கள்' },
  'Vendor directory': { hi: 'विक्रेता सूची', ta: 'விற்பனையாளர் பட்டியல்' },
  Employees: { hi: 'कर्मचारी', ta: 'ஊழியர்கள்' },
  // property
  'Property Dashboard': { hi: 'प्रॉपर्टी डैशबोर्ड', ta: 'சொத்து டாஷ்போர்டு' },
  'Company Selection & Property Master': { hi: 'कंपनी चयन और प्रॉपर्टी मास्टर', ta: 'நிறுவனத் தேர்வு & சொத்து முதன்மைப் பதிவு' },
  'Land Bank & Parcel Management': { hi: 'लैंड बैंक और भूखंड प्रबंधन', ta: 'நில வங்கி & மனை மேலாண்மை' },
  'Title Deed & Ownership Records': { hi: 'टाइटल डीड और स्वामित्व रिकॉर्ड', ta: 'பத்திரம் & உரிமைப் பதிவுகள்' },
  'Document Intelligence & RAG': { hi: 'दस्तावेज़ इंटेलिजेंस और RAG', ta: 'ஆவண நுண்ணறிவு & RAG' },
  'Government Land Records': { hi: 'सरकारी भूमि रिकॉर्ड', ta: 'அரசு நிலப் பதிவுகள்' },
  'Planning & Drawing Approvals': { hi: 'प्लानिंग और नक्शा स्वीकृति', ta: 'திட்ட & வரைபட ஒப்புதல்கள்' },
  'DTCP / CMDA / Panchayat Regulations': { hi: 'DTCP / CMDA / पंचायत नियम', ta: 'DTCP / CMDA / பஞ்சாயத்து விதிகள்' },
  'RERA & Real Estate Projects': { hi: 'RERA और रियल एस्टेट प्रोजेक्ट', ta: 'RERA & ரியல் எஸ்டேட் திட்டங்கள்' },
  'Legal & Regulatory Intelligence': { hi: 'कानूनी और नियामक इंटेलिजेंस', ta: 'சட்ட & ஒழுங்குமுறை நுண்ணறிவு' },
  'Guideline & Market Valuation': { hi: 'गाइडलाइन और बाज़ार मूल्यांकन', ta: 'வழிகாட்டு & சந்தை மதிப்பீடு' },
  'Ownership Chain & Title Search': { hi: 'स्वामित्व श्रृंखला और टाइटल खोज', ta: 'உரிமைச் சங்கிலி & பத்திரத் தேடல்' },
  'Legal Risk & Due Diligence': { hi: 'कानूनी जोखिम और ड्यू डिलिजेंस', ta: 'சட்ட அபாயம் & முன் ஆய்வு' },
  'GIS & Survey Mapping': { hi: 'GIS और सर्वे मैपिंग', ta: 'GIS & அளவை வரைபடம்' },
  'Historical Property Timeline': { hi: 'प्रॉपर्टी का इतिहास', ta: 'சொத்தின் வரலாற்றுக் காலவரிசை' },
  'Compliance & Renewal Tracker': { hi: 'अनुपालन और नवीनीकरण ट्रैकर', ta: 'இணக்கம் & புதுப்பித்தல் கண்காணிப்பு' },
  'Property Litigation & Disputes': { hi: 'प्रॉपर्टी मुकदमे और विवाद', ta: 'சொத்து வழக்குகள் & தகராறுகள்' },
  'Lease, Rental & Agreement Management': { hi: 'लीज़, किराया और अनुबंध प्रबंधन', ta: 'குத்தகை, வாடகை & ஒப்பந்த மேலாண்மை' },
  'Property Financial Intelligence': { hi: 'प्रॉपर्टी वित्तीय इंटेलिजेंस', ta: 'சொத்து நிதி நுண்ணறிவு' },
  'AI Property Legal Assistant': { hi: 'AI प्रॉपर्टी कानूनी सहायक', ta: 'AI சொத்து சட்ட உதவியாளர்' },
  'Reports, Audit & Professional Approval': { hi: 'रिपोर्ट, ऑडिट और प्रोफ़ेशनल स्वीकृति', ta: 'அறிக்கைகள், தணிக்கை & நிபுணர் ஒப்புதல்' },
  'Property Engine Configuration': { hi: 'प्रॉपर्टी इंजन सेटिंग', ta: 'சொத்து இயந்திர அமைப்பு' },
  // data & integrations
  'V-INTEL MAIL': { hi: 'V-INTEL MAIL', ta: 'V-INTEL MAIL' },
  'Unified inbox': { hi: 'एकीकृत इनबॉक्स', ta: 'ஒருங்கிணைந்த இன்பாக்ஸ்' },
  Mailboxes: { hi: 'मेलबॉक्स', ta: 'அஞ்சல் பெட்டிகள்' },
  Important: { hi: 'महत्वपूर्ण', ta: 'முக்கியமானவை' },
  'Company intelligence': { hi: 'कंपनी इंटेलिजेंस', ta: 'நிறுவன நுண்ணறிவு' },
  'Department view': { hi: 'विभाग दृश्य', ta: 'துறை பார்வை' },
  'AI assistant': { hi: 'AI सहायक', ta: 'AI உதவியாளர்' },
  'Search & discovery': { hi: 'खोज', ta: 'தேடல்' },
  'Security & DLP': { hi: 'सुरक्षा और DLP', ta: 'பாதுகாப்பு & DLP' },
  Automation: { hi: 'ऑटोमेशन', ta: 'தானியக்கம்' },
  Analytics: { hi: 'विश्लेषण', ta: 'பகுப்பாய்வு' },
  'Mail settings': { hi: 'मेल सेटिंग', ta: 'அஞ்சல் அமைப்புகள்' },
  'Integrations & data sources': { hi: 'इंटीग्रेशन और डेटा स्रोत', ta: 'இணைப்புகள் & தரவு மூலங்கள்' },
  'Import center': { hi: 'इम्पोर्ट सेंटर', ta: 'இறக்குமதி மையம்' },
  // administration
  'User rights': { hi: 'उपयोगकर्ता अधिकार', ta: 'பயனர் உரிமைகள்' },
  'Security & audit': { hi: 'सुरक्षा और ऑडिट', ta: 'பாதுகாப்பு & தணிக்கை' },
  'AI models': { hi: 'AI मॉडल', ta: 'AI மாதிரிகள்' },
  Settings: { hi: 'सेटिंग्स', ta: 'அமைப்புகள்' },
  // Root console tabs
  'Root console': { hi: 'रूट कंसोल', ta: 'ரூட் கன்சோல்' },
  Dashboard: { hi: 'डैशबोर्ड', ta: 'டாஷ்போர்டு' },
  Organisations: { hi: 'संगठन', ta: 'நிறுவனங்கள்' },
  Plans: { hi: 'प्लान', ta: 'திட்டங்கள்' },
  Billing: { hi: 'बिलिंग', ta: 'கட்டணம்' },
  'System health': { hi: 'सिस्टम हेल्थ', ta: 'கணினி நிலை' },
  Email: { hi: 'ईमेल', ta: 'மின்னஞ்சல்' },
  Audit: { hi: 'ऑडिट', ta: 'தணிக்கை' },
}

// Sentences and labels of the shell, the profile page and the help panel.
const TEXT = {
  'role.root': { en: 'Root Administrator', hi: 'रूट एडमिनिस्ट्रेटर', hinglish: 'Root Administrator', ta: 'ரூட் நிர்வாகி' },
  'role.support': { en: 'Root support', hi: 'रूट सपोर्ट', hinglish: 'Root support', ta: 'ரூட் ஆதரவு' },
  'role.orgAdmin': { en: 'Organisation administrator', hi: 'संगठन एडमिनिस्ट्रेटर', hinglish: 'Organisation administrator', ta: 'நிறுவன நிர்வாகி' },
  'role.orgUser': { en: 'Organisation user', hi: 'संगठन उपयोगकर्ता', hinglish: 'Organisation user', ta: 'நிறுவனப் பயனர்' },
  'shell.signOut': { en: 'Sign out', hi: 'साइन आउट', hinglish: 'Sign out', ta: 'வெளியேறு' },
  'shell.collapse': { en: 'Collapse', hi: 'छोटा करें', hinglish: 'Collapse', ta: 'சுருக்கு' },
  'shell.search': { en: 'Search cases, documents, entities...', hi: 'केस, दस्तावेज़, संस्थाएँ खोजें...', hinglish: 'Cases, documents, entities search karein...', ta: 'வழக்குகள், ஆவணங்கள், நிறுவனங்களைத் தேடுக...' },
  'shell.myProfile': { en: 'My profile & settings', hi: 'मेरी प्रोफ़ाइल और सेटिंग्स', hinglish: 'Meri profile & settings', ta: 'என் சுயவிவரம் & அமைப்புகள்' },
  // profile page
  'profile.title': { en: 'My profile', hi: 'मेरी प्रोफ़ाइल', hinglish: 'Meri profile', ta: 'என் சுயவிவரம்' },
  'profile.intro': { en: 'Your own details, photo, language and password. They apply only to your login.', hi: 'आपकी अपनी जानकारी, फ़ोटो, भाषा और पासवर्ड। ये केवल आपके लॉगिन पर लागू होते हैं।', hinglish: 'Aapki apni details, photo, language aur password. Ye sirf aapke login par lagu hote hain.', ta: 'உங்கள் விவரங்கள், புகைப்படம், மொழி மற்றும் கடவுச்சொல். இவை உங்கள் உள்நுழைவுக்கு மட்டுமே.' },
  'profile.details': { en: 'Personal details', hi: 'व्यक्तिगत जानकारी', hinglish: 'Personal details', ta: 'தனிப்பட்ட விவரங்கள்' },
  'profile.name': { en: 'Full name', hi: 'पूरा नाम', hinglish: 'Poora naam', ta: 'முழுப் பெயர்' },
  'profile.email': { en: 'Email (sign-in)', hi: 'ईमेल (लॉगिन)', hinglish: 'Email (login)', ta: 'மின்னஞ்சல் (உள்நுழைவு)' },
  'profile.phone': { en: 'Mobile', hi: 'मोबाइल', hinglish: 'Mobile', ta: 'கைப்பேசி' },
  'profile.jobTitle': { en: 'Designation', hi: 'पद', hinglish: 'Designation', ta: 'பதவி' },
  'profile.nameByAdmin': { en: 'Your name is set by your organisation administrator.', hi: 'आपका नाम आपके संगठन एडमिनिस्ट्रेटर तय करते हैं।', hinglish: 'Aapka naam aapke organisation administrator set karte hain.', ta: 'உங்கள் பெயரை உங்கள் நிறுவன நிர்வாகி அமைக்கிறார்.' },
  'profile.save': { en: 'Save profile', hi: 'प्रोफ़ाइल सेव करें', hinglish: 'Profile save karein', ta: 'சுயவிவரத்தைச் சேமி' },
  'profile.saved': { en: 'Saved.', hi: 'सेव हो गया।', hinglish: 'Save ho gaya.', ta: 'சேமிக்கப்பட்டது.' },
  'profile.photo': { en: 'Photo', hi: 'फ़ोटो', hinglish: 'Photo', ta: 'புகைப்படம்' },
  'profile.photoHint': { en: 'JPG, PNG or WEBP, up to 2 MB.', hi: 'JPG, PNG या WEBP, अधिकतम 2 MB।', hinglish: 'JPG, PNG ya WEBP, 2 MB tak.', ta: 'JPG, PNG அல்லது WEBP, 2 MB வரை.' },
  'profile.uploadPhoto': { en: 'Upload photo', hi: 'फ़ोटो अपलोड करें', hinglish: 'Photo upload karein', ta: 'புகைப்படத்தைப் பதிவேற்று' },
  'profile.removePhoto': { en: 'Remove', hi: 'हटाएँ', hinglish: 'Hatayein', ta: 'நீக்கு' },
  'profile.language': { en: 'Language', hi: 'भाषा', hinglish: 'Language', ta: 'மொழி' },
  'profile.portalLanguage': { en: 'Portal language', hi: 'पोर्टल की भाषा', hinglish: 'Portal ki language', ta: 'போர்டல் மொழி' },
  'profile.portalLanguageHint': { en: 'Menus, settings, help panel and tours. Detailed screens stay in English for now.', hi: 'मेनू, सेटिंग्स, हेल्प पैनल और टूर। विस्तृत स्क्रीन अभी अंग्रेज़ी में रहेंगी।', hinglish: 'Menus, settings, help panel aur tours. Andar ki detailed screens abhi English me rahengi.', ta: 'மெனுக்கள், அமைப்புகள், உதவிப் பலகம் மற்றும் சுற்றுலா. விரிவான திரைகள் தற்போது ஆங்கிலத்தில் இருக்கும்.' },
  'profile.helpLanguage': { en: 'Help assistant language', hi: 'हेल्प असिस्टेंट की भाषा', hinglish: 'Help assistant ki language', ta: 'உதவியாளர் மொழி' },
  'profile.helpLanguageHint': { en: 'Languages marked AI need the AI service on the server; without it answers come in English.', hi: 'AI वाली भाषाओं के लिए सर्वर पर AI सेवा चाहिए; उसके बिना जवाब अंग्रेज़ी में आएँगे।', hinglish: 'AI wali languages ke liye server par AI service chahiye; uske bina jawab English me aayenge.', ta: 'AI எனக் குறிக்கப்பட்ட மொழிகளுக்கு சர்வரில் AI சேவை தேவை; இல்லையெனில் பதில்கள் ஆங்கிலத்தில் வரும்.' },
  'profile.saveLanguage': { en: 'Save language', hi: 'भाषा सेव करें', hinglish: 'Language save karein', ta: 'மொழியைச் சேமி' },
  'profile.password': { en: 'Change password', hi: 'पासवर्ड बदलें', hinglish: 'Password badlein', ta: 'கடவுச்சொல்லை மாற்று' },
  'profile.security': { en: 'Sign-in & security', hi: 'लॉगिन और सुरक्षा', hinglish: 'Login & security', ta: 'உள்நுழைவு & பாதுகாப்பு' },
  'profile.securityNote': { en: 'Changing the password signs you out on other devices.', hi: 'पासवर्ड बदलने से दूसरे डिवाइस पर आप साइन आउट हो जाएँगे।', hinglish: 'Password badalne se doosre devices par aap sign out ho jaayenge.', ta: 'கடவுச்சொல்லை மாற்றினால் மற்ற சாதனங்களில் வெளியேற்றப்படுவீர்கள்.' },
  // help panel
  'help.button': { en: 'Help', hi: 'मदद', hinglish: 'Help', ta: 'உதவி' },
  'help.title': { en: 'Help assistant', hi: 'हेल्प असिस्टेंट', hinglish: 'Help assistant', ta: 'உதவியாளர்' },
  'help.subtitle.root': { en: 'Root Admin', hi: 'रूट एडमिन', hinglish: 'Root Admin', ta: 'ரூட் நிர்வாகம்' },
  'help.subtitle.org-admin': { en: 'Organisation admin', hi: 'संगठन एडमिन', hinglish: 'Organisation admin', ta: 'நிறுவன நிர்வாகம்' },
  'help.subtitle.user': { en: 'Your portal', hi: 'आपका पोर्टल', hinglish: 'Aapka portal', ta: 'உங்கள் போர்டல்' },
  'help.guides': { en: 'Guides', hi: 'गाइड', hinglish: 'Guides', ta: 'வழிகாட்டிகள்' },
  'help.tour': { en: 'Tour', hi: 'टूर', hinglish: 'Tour', ta: 'சுற்றுலா' },
  'help.welcome': {
    en: 'Hello! I am your portal guide. Ask me where a setting is, how to activate a user, how to give rights or what a menu does. I will give you the steps and open the right screen.',
    hi: 'नमस्ते! मैं पोर्टल गाइड हूँ। पूछिए — कोई सेटिंग कहाँ है, उपयोगकर्ता को सक्रिय कैसे करें, अधिकार कैसे दें, कौन-सा मेनू क्या करता है। मैं स्टेप बताऊँगा और सही स्क्रीन खोल दूँगा।',
    hinglish: 'Namaste! Main portal ka guide hoon. Poochiye — setting kahan hai, user ko active kaise karein, rights kaise dein, kaunsa menu kya karta hai. Main steps bataunga aur sahi screen khol dunga.',
    ta: 'வணக்கம்! நான் உங்கள் போர்டல் வழிகாட்டி. ஒரு அமைப்பு எங்கே உள்ளது, பயனரை எப்படிச் செயல்படுத்துவது, உரிமைகள் எப்படி வழங்குவது, எந்த மெனு என்ன செய்கிறது என்று கேளுங்கள். படிகளைச் சொல்லி சரியான திரையைத் திறப்பேன்.',
  },
  'help.placeholder': { en: 'e.g. how do I give rights to a user?', hi: 'जैसे: उपयोगकर्ता को अधिकार कैसे दें?', hinglish: 'jaise: user ko rights kaise de?', ta: 'எ.கா. பயனருக்கு உரிமைகள் எப்படி வழங்குவது?' },
  'help.ask': { en: 'Ask a question', hi: 'प्रश्न पूछें', hinglish: 'Sawaal poochiye', ta: 'கேள்வி கேளுங்கள்' },
  'help.send': { en: 'Send', hi: 'भेजें', hinglish: 'Send', ta: 'அனுப்பு' },
  'help.thinking': { en: 'Thinking…', hi: 'सोच रहा हूँ…', hinglish: 'Soch raha hoon…', ta: 'யோசிக்கிறேன்…' },
  'help.open': { en: 'Open', hi: 'खोलें', hinglish: 'Open', ta: 'திற' },
  'help.showMe': { en: 'Show me', hi: 'दिखाइए', hinglish: 'Show me', ta: 'காட்டு' },
  'help.related': { en: 'Related', hi: 'संबंधित', hinglish: 'Related', ta: 'தொடர்புடையவை' },
  'help.fromGuide': { en: 'From the portal guide', hi: 'पोर्टल गाइड से', hinglish: 'Portal guide se', ta: 'போர்டல் வழிகாட்டியிலிருந்து' },
  'help.fromAi': { en: 'AI answer from the portal guide', hi: 'पोर्टल गाइड से AI उत्तर', hinglish: 'Portal guide se AI jawab', ta: 'போர்டல் வழிகாட்டியிலிருந்து AI பதில்' },
  'help.answerLanguage': { en: 'Answer language', hi: 'उत्तर की भाषा', hinglish: 'Jawab ki language', ta: 'பதில் மொழி' },
  'help.networkError': { en: 'Network problem. Please try again.', hi: 'नेटवर्क समस्या। कृपया फिर कोशिश करें।', hinglish: 'Network problem. Phir try karein.', ta: 'இணையச் சிக்கல். மீண்டும் முயலவும்.' },
  'help.back': { en: 'Back to questions', hi: 'प्रश्नों पर वापस', hinglish: 'Sawaalon par wapas', ta: 'கேள்விகளுக்குத் திரும்பு' },
  'help.guidesIntro': { en: 'User guides (PDF) with screenshots, step by step.', hi: 'स्क्रीनशॉट सहित, स्टेप-बाय-स्टेप यूज़र गाइड (PDF)।', hinglish: 'Screenshots ke saath step-by-step user guides (PDF).', ta: 'திரைப்படங்களுடன் படிப்படியான பயனர் வழிகாட்டிகள் (PDF).' },
  'help.guidesForUsers': { en: 'Give the company user guide to your users.', hi: 'कंपनी यूज़र गाइड अपने उपयोगकर्ताओं को दें।', hinglish: 'Company user guide apne users ko dijiye.', ta: 'நிறுவனப் பயனர் வழிகாட்டியை உங்கள் பயனர்களுக்கு வழங்குங்கள்.' },
  'help.download': { en: 'Download', hi: 'डाउनलोड', hinglish: 'Download', ta: 'பதிவிறக்கு' },
  'help.loading': { en: 'Loading…', hi: 'लोड हो रहा है…', hinglish: 'Load ho raha hai…', ta: 'ஏற்றுகிறது…' },
  'help.notPublished': { en: 'Not published on this server yet', hi: 'इस सर्वर पर अभी उपलब्ध नहीं', hinglish: 'Is server par abhi nahi hai', ta: 'இந்த சர்வரில் இன்னும் வெளியிடப்படவில்லை' },
  'tour.offerTitle': { en: 'New here? Take a quick tour', hi: 'नए हैं? एक छोटा टूर लें', hinglish: 'Naye hain? Ek chhota tour lijiye', ta: 'புதியவரா? ஒரு சிறு சுற்றுலா பாருங்கள்' },
  'tour.offerBody': { en: 'See where everything is in about a minute. You can restart it any time from Help.', hi: 'लगभग एक मिनट में देखें कि सब कुछ कहाँ है। इसे कभी भी Help से फिर चला सकते हैं।', hinglish: 'Ek minute me dekhiye sab kahan hai. Help se kabhi bhi dobara chala sakte hain.', ta: 'ஒரு நிமிடத்தில் எல்லாம் எங்கே உள்ளது என்று பாருங்கள். உதவியிலிருந்து எப்போது வேண்டுமானாலும் மீண்டும் தொடங்கலாம்.' },
  'tour.notNow': { en: 'Not now', hi: 'अभी नहीं', hinglish: 'Abhi nahi', ta: 'இப்போது வேண்டாம்' },
  'tour.start': { en: 'Start tour', hi: 'टूर शुरू करें', hinglish: 'Tour shuru karein', ta: 'சுற்றுலாவைத் தொடங்கு' },
  'tour.next': { en: 'Next', hi: 'आगे', hinglish: 'Next', ta: 'அடுத்து' },
  'tour.back': { en: 'Back', hi: 'पीछे', hinglish: 'Back', ta: 'பின்' },
  'tour.skip': { en: 'Skip tour', hi: 'टूर छोड़ें', hinglish: 'Tour skip karein', ta: 'சுற்றுலாவைத் தவிர்' },
  'tour.done': { en: 'Done', hi: 'पूर्ण', hinglish: 'Done', ta: 'முடிந்தது' },
  'tour.opening': { en: 'Opening…', hi: 'खुल रहा है…', hinglish: 'Khul raha hai…', ta: 'திறக்கிறது…' },
  'pw.current': { en: 'Current password', hi: 'मौजूदा पासवर्ड', hinglish: 'Current password', ta: 'தற்போதைய கடவுச்சொல்' },
  'pw.new': { en: 'New password', hi: 'नया पासवर्ड', hinglish: 'Naya password', ta: 'புதிய கடவுச்சொல்' },
  'pw.rule': { en: 'At least 8 characters with a letter and a digit.', hi: 'कम से कम 8 अक्षर, जिनमें एक अक्षर और एक अंक हो।', hinglish: 'Kam se kam 8 characters, ek letter aur ek digit ke saath.', ta: 'குறைந்தது 8 எழுத்துகள், ஒரு எழுத்தும் ஒரு எண்ணும் வேண்டும்.' },
  'pw.repeat': { en: 'Repeat new password', hi: 'नया पासवर्ड दोबारा लिखें', hinglish: 'Naya password dobara likhein', ta: 'புதிய கடவுச்சொல்லை மீண்டும் உள்ளிடவும்' },
  'pw.change': { en: 'Change password', hi: 'पासवर्ड बदलें', hinglish: 'Password badlein', ta: 'கடவுச்சொல்லை மாற்று' },
  'pw.saving': { en: 'Saving…', hi: 'सेव हो रहा है…', hinglish: 'Save ho raha hai…', ta: 'சேமிக்கிறது…' },
  'pw.mismatch': { en: 'The new passwords do not match.', hi: 'दोनों नए पासवर्ड मेल नहीं खाते।', hinglish: 'Dono naye password match nahi karte.', ta: 'புதிய கடவுச்சொற்கள் பொருந்தவில்லை.' },
  'pw.changed': { en: 'Password changed.', hi: 'पासवर्ड बदल गया।', hinglish: 'Password badal gaya.', ta: 'கடவுச்சொல் மாற்றப்பட்டது.' },
} satisfies Record<string, Record<PortalLanguage, string>>

export type TextKey = keyof typeof TEXT

export function translate(language: PortalLanguage, key: TextKey): string {
  return TEXT[key][language] ?? TEXT[key].en
}

/** Menu or group name in the portal language (Hinglish and English keep the English name). */
export function menuText(language: PortalLanguage, label: string): string {
  if (language === 'en' || language === 'hinglish') return label
  return MENU_TEXT[label]?.[language] ?? label
}
