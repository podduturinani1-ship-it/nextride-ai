import type { AILanguage, PlaceCategory } from '../types/ai'

export interface AIStrings {
  title: string
  subtitle: string
  openLabel: string
  closeLabel: string
  tabChat: string
  tabHistory: string
  tabPlaces: string
  tabMemory: string
  inputPlaceholder: string
  send: string
  sending: string
  retry: string
  newChat: string
  deleteChat: string
  confirmDelete: string
  cancel: string
  unconfiguredTitle: string
  unconfiguredBody: string
  emptyChat: string
  greetingTitle: string
  liveUpdateLabel: string
  emptyHistory: string
  placesSearchPlaceholder: string
  placesSearchButton: string
  placesEmpty: string
  placesNote: string
  memoryTitle: string
  memoryToggle: string
  memoryDescription: string
  languageLabel: string
  vehicleLabel: string
  travelStyleLabel: string
  notesLabel: string
  addNotePlaceholder: string
  addNote: string
  savePrefs: string
  clearPrefs: string
  clearPrefsConfirm: string
  reviewTitle: string
  reviewSubtitle: string
  reviewCommentPlaceholder: string
  reviewSubmit: string
  reviewSkip: string
  reviewDismiss: string
  reviewSaved: string
  historyVsMemory: string
  openInMaps: string
  noRatingsNote: string
  categories: Record<PlaceCategory, string>
}

export const AI_I18N: Record<AILanguage, AIStrings> = {
  en: {
    title: 'Travel Companion',
    subtitle: 'Hyderabad · Read-only assistant',
    openLabel: 'Open AI Travel Companion',
    closeLabel: 'Close AI Travel Companion',
    tabChat: 'Chat',
    tabHistory: 'History',
    tabPlaces: 'Places',
    tabMemory: 'Memory',
    inputPlaceholder: 'Ask about your trip or Hyderabad places...',
    send: 'Send',
    sending: 'Thinking...',
    retry: 'Retry',
    newChat: 'New chat',
    deleteChat: 'Delete conversation',
    confirmDelete: 'Confirm delete',
    cancel: 'Cancel',
    unconfiguredTitle: 'AI assistant not configured',
    unconfiguredBody:
      'Configure AI_PROVIDER (gemini or openai) with its API key and model on the backend server to enable live AI replies. You can still browse real Hyderabad places and submit ride reviews.',
    emptyChat:
      'Ask about your current ride, Metro + Ride vs Direct options, or real places in Hyderabad. The assistant never modifies bookings.',
    greetingTitle: 'Hi! How can I help with your Hyderabad trip today?',
    liveUpdateLabel: 'Live ride update',
    emptyHistory: 'No saved conversations yet.',
    placesSearchPlaceholder: 'Search area or dish in Hyderabad...',
    placesSearchButton: 'Search',
    placesEmpty: 'No matching places found in Hyderabad.',
    placesNote:
      'From OpenStreetMap Nominatim. Ratings, prices, and live opening hours are unavailable.',
    memoryTitle: 'Language & Memory',
    memoryToggle: 'Remember my travel preferences',
    memoryDescription: 'Off by default. Turning this off clears saved preference fields immediately.',
    languageLabel: 'Preferred language',
    vehicleLabel: 'Preferred vehicle (optional)',
    travelStyleLabel: 'Travel style (optional)',
    notesLabel: 'Saved notes',
    addNotePlaceholder: 'e.g. Prefer metro for long trips',
    addNote: 'Add',
    savePrefs: 'Save preferences',
    clearPrefs: 'Delete saved preferences',
    clearPrefsConfirm: 'Confirm delete',
    reviewTitle: 'Rate your completed ride',
    reviewSubtitle: 'Your explicit confirmation is required before submitting.',
    reviewCommentPlaceholder: 'Optional comment about your trip...',
    reviewSubmit: 'Submit review',
    reviewSkip: 'Skip for now',
    reviewDismiss: 'Dismiss',
    reviewSaved: 'Review saved. Thank you!',
    historyVsMemory:
      'Conversation history and saved preferences are stored separately. Delete either anytime.',
    openInMaps: 'Open in Maps',
    noRatingsNote: 'Ratings/hours N/A',
    categories: {
      restaurants: 'Restaurants',
      food: 'Food & Cafes',
      attractions: 'Attractions',
      shopping: 'Shopping',
      entertainment: 'Entertainment',
      nearby: 'Near ride',
    },
  },
  te: {
    title: 'ప్రయాణ సహాయకుడు',
    subtitle: 'హైదరాబాద్ · కేవలం సూచనల కోసం',
    openLabel: 'AI ప్రయాణ సహాయకుడిని తెరవండి',
    closeLabel: 'AI ప్రయాణ సహాయకుడిని మూసివేయండి',
    tabChat: 'చాట్',
    tabHistory: 'చరిత్ర',
    tabPlaces: 'ప్రదేశాలు',
    tabMemory: 'జ్ఞాపకం',
    inputPlaceholder: 'మీ ప్రయాణం లేదా హైదరాబాద్ ప్రదేశాల గురించి అడగండి...',
    send: 'పంపండి',
    sending: 'వేచి ఉండండి...',
    retry: 'మళ్లీ ప్రయత్నించండి',
    newChat: 'కొత్త చాట్',
    deleteChat: 'సంభాషణ తొలగించండి',
    confirmDelete: 'తొలగించండి',
    cancel: 'రద్దు',
    unconfiguredTitle: 'AI సహాయకుడు ఇంకా సెటప్ కాలేదు',
    unconfiguredBody:
      'లైవ్ AI సమాధానాల కోసం బ్యాకెండ్ సర్వర్‌లో AI_PROVIDER (gemini లేదా openai), API కీ మరియు మోడల్ సెటప్ చేయాలి. మీరు హైదరాబాద్ ప్రదేశాలను చూడవచ్చు మరియు రివ్యూ ఇవ్వవచ్చు.',
    emptyChat:
      'మీ ప్రస్తుత రైడ్, మెట్రో + రైడ్ ఎంపికలు లేదా హైదరాబాద్ ప్రదేశాల గురించి అడగండి. ఇది బుకింగ్‌లను మార్చదు.',
    greetingTitle: 'నమస్కారం! ఈ రోజు మీ హైదరాబాద్ ప్రయాణంలో నేను ఎలా సహాయం చేయగలను?',
    liveUpdateLabel: 'లైవ్ రైడ్ అప్‌డేట్',
    emptyHistory: 'ఇంకా సంభాషణలు లేవు.',
    placesSearchPlaceholder: 'హైదరాబాద్‌లో ప్రాంతం లేదా ఆహారం వెతకండి...',
    placesSearchButton: 'వెతకండి',
    placesEmpty: 'హైదరాబాద్‌లో సరిపోయే ప్రదేశాలు దొరకలేదు.',
    placesNote:
      'OpenStreetMap Nominatim నుండి. రేటింగ్‌లు, ధరలు మరియు పని సమయాలు అందుబాటులో లేవు.',
    memoryTitle: 'భాష & జ్ఞాపకం',
    memoryToggle: 'నా ప్రయాణ ప్రాధాన్యతలను గుర్తుంచుకోండి',
    memoryDescription: 'డిఫాల్ట్‌గా ఆఫ్‌లో ఉంటుంది. ఆఫ్ చేస్తే సేవ్ చేసిన ప్రాధాన్యతలు వెంటనే తొలగించబడతాయి.',
    languageLabel: 'భాష',
    vehicleLabel: 'వాహన ఎంపిక (ఐచ్ఛికం)',
    travelStyleLabel: 'ప్రయాణ శైలి (ఐచ్ఛికం)',
    notesLabel: 'సేవ్ చేసిన గమనికలు',
    addNotePlaceholder: 'ఉదా: దూర ప్రయాణాలకు మెట్రో',
    addNote: 'జోడించు',
    savePrefs: 'ప్రాధాన్యతలు సేవ్ చేయండి',
    clearPrefs: 'ప్రాధాన్యతలు తొలగించండి',
    clearPrefsConfirm: 'తొలగించండి',
    reviewTitle: 'పూర్తయిన రైడ్‌కు రేటింగ్ ఇవ్వండి',
    reviewSubtitle: 'సమర్పించడానికి ముందు మీ నిర్ధారణ అవసరం.',
    reviewCommentPlaceholder: 'మీ ప్రయాణం గురించి గమనిక (ఐచ్ఛికం)...',
    reviewSubmit: 'రివ్యూ పంపండి',
    reviewSkip: 'తర్వాత',
    reviewDismiss: 'మూసివేయి',
    reviewSaved: 'మీ రివ్యూ సేవ్ చేయబడింది. ధన్యవాదాలు!',
    historyVsMemory:
      'చాట్ చరిత్ర మరియు సేవ్ చేసిన ప్రాధాన్యతలు వేర్వేరుగా నిల్వ చేయబడతాయి.',
    openInMaps: 'మ్యాప్స్‌లో చూడండి',
    noRatingsNote: 'రేటింగ్/సమయాలు లేవు',
    categories: {
      restaurants: 'రెస్టారెంట్లు',
      food: 'ఆహారం',
      attractions: 'పర్యాటక స్థలాలు',
      shopping: 'షాపింగ్',
      entertainment: 'వినోదం',
      nearby: 'రైడ్ దగ్గర',
    },
  },
  hi: {
    title: 'यात्रा सहायक',
    subtitle: 'हैदराबाद · केवल जानकारी',
    openLabel: 'AI यात्रा सहायक खोलें',
    closeLabel: 'AI यात्रा सहायक बंद करें',
    tabChat: 'चैट',
    tabHistory: 'इतिहास',
    tabPlaces: 'जगहें',
    tabMemory: 'मेमोरी',
    inputPlaceholder: 'अपनी यात्रा या हैदराबाद की जगहों के बारे में पूछें...',
    send: 'भेजें',
    sending: 'सोच रहा है...',
    retry: 'फिर से कोशिश करें',
    newChat: 'नई चैट',
    deleteChat: 'बातचीत हटाएं',
    confirmDelete: 'हटाने की पुष्टि करें',
    cancel: 'रद्द करें',
    unconfiguredTitle: 'AI सहायक कॉन्फ़िगर नहीं है',
    unconfiguredBody:
      'लाइव AI उत्तरों के लिए बैकएंड सर्वर पर AI_PROVIDER (gemini या openai), API कुंजी और मॉडल कॉन्फ़िगर करें। आप अभी भी हैदराबाद की जगहें देख सकते हैं और राइड रिव्यू दे सकते हैं।',
    emptyChat:
      'अपनी वर्तमान राइड, मेट्रो + राइड विकल्पों या हैदराबाद की जगहों के बारे में पूछें। यह बुकिंग नहीं बदलता।',
    greetingTitle: 'नमस्ते! आज आपकी हैदराबाद यात्रा में मैं आपकी क्या मदद कर सकता हूँ?',
    liveUpdateLabel: 'लाइव राइड अपडेट',
    emptyHistory: 'अभी कोई बातचीत सहेजी नहीं गई है।',
    placesSearchPlaceholder: 'हैदराबाद में जगह या खाना खोजें...',
    placesSearchButton: 'खोजें',
    placesEmpty: 'हैदराबाद में कोई मिलती-जुलती जगह नहीं मिली।',
    placesNote:
      'OpenStreetMap Nominatim से। रेटिंग, कीमतें और लाइव खुलने का समय उपलब्ध नहीं है।',
    memoryTitle: 'भाषा और मेमोरी',
    memoryToggle: 'मेरी यात्रा प्राथमिकताएँ याद रखें',
    memoryDescription: 'डिफ़ॉल्ट रूप से बंद। इसे बंद करने पर सहेजी गई प्राथमिकताएँ तुरंत हट जाती हैं।',
    languageLabel: 'पसंदीदा भाषा',
    vehicleLabel: 'पसंदीदा वाहन (वैकल्पिक)',
    travelStyleLabel: 'यात्रा शैली (वैकल्पिक)',
    notesLabel: 'सहेजे गए नोट्स',
    addNotePlaceholder: 'उदा: लंबी दूरी के लिए मेट्रो',
    addNote: 'जोड़ें',
    savePrefs: 'प्राथमिकताएँ सहेजें',
    clearPrefs: 'प्राथमिकताएँ हटाएं',
    clearPrefsConfirm: 'हटाएं',
    reviewTitle: 'अपनी पूरी हुई राइड को रेट करें',
    reviewSubtitle: 'सबमिट करने से पहले आपकी स्पष्ट पुष्टि आवश्यक है।',
    reviewCommentPlaceholder: 'यात्रा के बारे में वैकल्पिक टिप्पणी...',
    reviewSubmit: 'रिव्यू सबमिट करें',
    reviewSkip: 'अभी छोड़ें',
    reviewDismiss: 'बंद करें',
    reviewSaved: 'रिव्यू सहेजा गया। धन्यवाद!',
    historyVsMemory:
      'बातचीत का इतिहास और सहेजी गई प्राथमिकताएँ अलग-अलग संग्रहीत होती हैं।',
    openInMaps: 'मैप्स में खोलें',
    noRatingsNote: 'रेटिंग/समय उपलब्ध नहीं',
    categories: {
      restaurants: 'रेस्टोरेंट',
      food: 'खाना और कैफ़े',
      attractions: 'पर्यटन स्थल',
      shopping: 'शॉपिंग',
      entertainment: 'मनोरंजन',
      nearby: 'राइड के पास',
    },
  },
}

export const LANGUAGE_LABELS: Array<{ id: AILanguage; native: string }> = [
  { id: 'en', native: 'EN' },
  { id: 'te', native: 'తెలుగు' },
  { id: 'hi', native: 'हिन्दी' },
]
