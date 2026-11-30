import type { LanguageCode } from './types';

export interface LanguageStrings {
  label: string;
  shortLabel: string;
  selectPartLabel: string;
  doneLabel: string;
  nextCheckIn: string;
  duePrompt: (partCode: string, paramName: string) => string;
  askParam: (paramName: string) => string;
  readback: (paramName: string, value: string) => string;
  outOfTolerance: (paramName: string, value: string, min: number, max: number) => string;
  didYouMean: (value: number) => string;
  tooNoisy: string;
  didntGetYou: string;
  manualEntryRequired: string;
  summary: (total: number, outOfSpec: number) => string;
  unrecordedFlagged: (paramName: string) => string;
  helpText: string;
  hintStrip: string;
  listeningLabel: string;
  yesLabel: string;
  noLabel: string;
  recheckLabel: string;
  confirmLabel: string;
}

export const LANGUAGES: Record<LanguageCode, LanguageStrings> = {
  'en-IN': {
    label: 'English (IN)',
    shortLabel: 'EN',
    selectPartLabel: 'Select Part to Check',
    doneLabel: 'Done · Select Next Part',
    nextCheckIn: 'Next check in',
    duePrompt: (partCode, paramName) => `${partCode} check due. ${paramName}?`,
    askParam: (paramName) => `${paramName}?`,
    readback: (paramName, value) => `${paramName} ${value}. Correct?`,
    outOfTolerance: (paramName, value, min, max) =>
      `${paramName} ${value}, out of tolerance. Limit ${min} to ${max}. Recheck or confirm?`,
    didYouMean: (value) => `Did you mean ${value}?`,
    tooNoisy: 'Too noisy, please repeat.',
    didntGetYou: "I didn't get you, please repeat.",
    manualEntryRequired: 'Manual entry required.',
    summary: (total, outOfSpec) =>
      outOfSpec === 0
        ? `All ${total} logged. All in spec.`
        : `All ${total} logged. ${outOfSpec} out of spec.`,
    unrecordedFlagged: (paramName) => `${paramName} unrecorded. Flagged for supervisor.`,
    helpText: 'Say a reading, or say repeat, correct, skip, or stop.',
    hintStrip: 'Say: repeat · correct · skip',
    listeningLabel: 'Listening…',
    yesLabel: 'Yes',
    noLabel: 'No',
    recheckLabel: 'Recheck',
    confirmLabel: 'Confirm',
  },
  'hi-IN': {
    label: 'हिन्दी (HI)',
    shortLabel: 'HI',
    selectPartLabel: 'जांच के लिए पार्ट चुनें',
    doneLabel: 'पूर्ण · अगला पार्ट चुनें',
    nextCheckIn: 'अगली जांच',
    duePrompt: (partCode, paramName) => `${partCode} जांच का समय हो गया। ${paramName}?`,
    askParam: (paramName) => `${paramName} बताएं?`,
    readback: (paramName, value) => `${paramName} ${value}। सही है?`,
    outOfTolerance: (paramName, value, min, max) =>
      `${paramName} ${value}, सीमा से बाहर है। सीमा ${min} से ${max}। दोबारा जांचें या कन्फर्म करें?`,
    didYouMean: (value) => `क्या आपका मतलब ${value} था?`,
    tooNoisy: 'बहुत शोर है, कृपया दोबारा बोलें।',
    didntGetYou: 'मैं समझ नहीं पाया, कृपया दोबारा बोलें।',
    manualEntryRequired: 'मैन्युअल एंट्री आवश्यक है।',
    summary: (total, outOfSpec) =>
      outOfSpec === 0
        ? `सभी ${total} दर्ज हो गए। सब सही हैं।`
        : `सभी ${total} दर्ज हो गए। ${outOfSpec} सीमा से बाहर।`,
    unrecordedFlagged: (paramName) => `${paramName} दर्ज नहीं हुआ। सुपरवाइजर को सूचित किया।`,
    helpText: 'माप बोलें, या कहें: दोबारा, सुधार, छोड़ो, बंद।',
    hintStrip: 'बोलें: दोबारा · सुधार · छोड़ो',
    listeningLabel: 'सुन रहा हूँ…',
    yesLabel: 'हाँ (Yes)',
    noLabel: 'नहीं (No)',
    recheckLabel: 'दोबारा जांचें',
    confirmLabel: 'कन्फर्म',
  },
  'ta-IN': {
    label: 'தமிழ் (TA)',
    shortLabel: 'TA',
    selectPartLabel: 'சோதிக்க பகுதியைத் தேர்ந்தெடுக்கவும்',
    doneLabel: 'முடிந்தது · அடுத்த பகுதி',
    nextCheckIn: 'அடுத்த சோதனை',
    duePrompt: (partCode, paramName) => `${partCode} சோதனை நேரம். ${paramName}?`,
    askParam: (paramName) => `${paramName} சொல்லுங்கள்?`,
    readback: (paramName, value) => `${paramName} ${value}. சரியா?`,
    outOfTolerance: (paramName, value, min, max) =>
      `${paramName} ${value}, அளவிற்கு வெளியே உள்ளது. வரம்பு ${min} முதல் ${max}. மறுபடியும் சோதிக்கவா அல்லது உறுதிப்படுத்தவா?`,
    didYouMean: (value) => `நீங்கள் ${value} என்று சொன்னீர்களா?`,
    tooNoisy: 'அதிக சத்தம், தயவுசெய்து மீண்டும் சொல்லவும்.',
    didntGetYou: 'எனக்குப் புரியவில்லை, தயவுசெய்து மீண்டும் சொல்லவும்.',
    manualEntryRequired: 'கைமுறை உள்ளீடு தேவை.',
    summary: (total, outOfSpec) =>
      outOfSpec === 0
        ? `அனைத்து ${total} பதிவு செய்யப்பட்டன. அனைத்தும் சரி.`
        : `அனைத்து ${total} பதிவு செய்யப்பட்டன. ${outOfSpec} அளவிற்கு வெளியே.`,
    unrecordedFlagged: (paramName) => `${paramName} பதிவாகவில்லை. மேற்பார்வையாளருக்கு அனுப்பப்பட்டது.`,
    helpText: 'அளவைச் சொல்லுங்கள், அல்லது மறுபடியும், மாற்று, விடு, நிறுத்து எனச் சொல்லுங்கள்.',
    hintStrip: 'சொல்லுங்கள்: மறுபடியும் · மாற்று · விடு',
    listeningLabel: 'கேட்கிறேன்…',
    yesLabel: 'ஆமா (Yes)',
    noLabel: 'இல்லை (No)',
    recheckLabel: 'மறுசோதனை',
    confirmLabel: 'உறுதி',
  },
  'te-IN': {
    label: 'తెలుగు (TE)',
    shortLabel: 'TE',
    selectPartLabel: 'తనిఖీ కోసం పార్ట్ ఎంచుకోండి',
    doneLabel: 'పూర్తయింది · తదుపరి పార్ట్',
    nextCheckIn: 'తదుపరి తనిఖీ',
    duePrompt: (partCode, paramName) => `${partCode} తనిఖీ సమయం. ${paramName}?`,
    askParam: (paramName) => `${paramName} చెప్పండి?`,
    readback: (paramName, value) => `${paramName} ${value}. సరైనదేనా?`,
    outOfTolerance: (paramName, value, min, max) =>
      `${paramName} ${value}, పరిమితి దాటింది. పరిమితి ${min} నుండి ${max}. మళ్ళీ తనిఖీ చేయాలా లేదా నిర్ధారించాలా?`,
    didYouMean: (value) => `మీ ఉద్దేశ్యం ${value} నా?`,
    tooNoisy: 'శబ్దం ఎక్కువగా ఉంది, దయచేసి మళ్ళీ చెప్పండి.',
    didntGetYou: 'నాకు అర్థం కాలేదు, దయచేసి మళ్ళీ చెప్పండి.',
    manualEntryRequired: 'మాన్యువల్ ఎంట్రీ అవసరం.',
    summary: (total, outOfSpec) =>
      outOfSpec === 0
        ? `మొత్తం ${total} నమోదయ్యాయి. అన్నీ సరిగ్గా ఉన్నాయి.`
        : `మొత్తం ${total} నమోదయ్యాయి. ${outOfSpec} పరిమితి దాటాయి.`,
    unrecordedFlagged: (paramName) => `${paramName} నమోదు కాలేదు. సూపర్‌వైజర్‌కు పంపబడింది.`,
    helpText: 'విలువ చెప్పండి, లేదా మళ్ళీ, మార్చు, వదిలేయ్, ఆపు అని చెప్పండి.',
    hintStrip: 'చెప్పండి: మళ్ళీ · మార్చు · వదిలేయ్',
    listeningLabel: 'వింటున్నాను…',
    yesLabel: 'అవును (Yes)',
    noLabel: 'కాదు (No)',
    recheckLabel: 'మళ్ళీ తనిఖీ',
    confirmLabel: 'నిర్ధారించు',
  },
};
