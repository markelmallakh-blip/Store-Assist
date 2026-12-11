/**
 * Built-in English → Arabic for shipments when no AI key is connected: common Egyptian names,
 * Cairo/Giza/Alex areas and address words. Words it doesn't know stay as they are, for the admin to fix.
 */

const NAMES: Record<string, string> = {
  ahmed: "أحمد", ahmad: "أحمد", mohamed: "محمد", mohammed: "محمد", muhammad: "محمد", mohammad: "محمد", mohamad: "محمد",
  mahmoud: "محمود", mahmod: "محمود", mostafa: "مصطفى", mustafa: "مصطفى", moustafa: "مصطفى", ali: "علي", omar: "عمر", omer: "عمر",
  amr: "عمرو", amro: "عمرو", khaled: "خالد", khalid: "خالد", hassan: "حسن", hasan: "حسن", hussein: "حسين", hossam: "حسام",
  hosam: "حسام", ibrahim: "إبراهيم", ebrahim: "إبراهيم", islam: "إسلام", eslam: "إسلام", youssef: "يوسف", yousef: "يوسف",
  yousif: "يوسف", joseph: "جوزيف", karim: "كريم", kareem: "كريم", tarek: "طارق", tarik: "طارق", tamer: "تامر", tamir: "تامر",
  sherif: "شريف", sameh: "سامح", samy: "سامي", sami: "سامي", walid: "وليد", waleed: "وليد", hany: "هاني", hani: "هاني",
  hesham: "هشام", hisham: "هشام", ayman: "أيمن", emad: "عماد", ehab: "إيهاب", essam: "عصام", ashraf: "أشرف", adel: "عادل",
  magdy: "مجدي", medhat: "مدحت", nabil: "نبيل", nader: "نادر", nady: "نادي", nadi: "نادي", osama: "أسامة", ossama: "أسامة",
  ramy: "رامي", rami: "رامي", reda: "رضا", saad: "سعد", said: "سعيد", saeed: "سعيد", sayed: "سيد", sayd: "سيد", sobhy: "صبحي",
  wael: "وائل", yasser: "ياسر", yaser: "ياسر", yehia: "يحيى", yahia: "يحيى", zaki: "زكي", ziad: "زياد", zeyad: "زياد",
  abdallah: "عبدالله", abdullah: "عبدالله", abdelrahman: "عبدالرحمن", abdulrahman: "عبدالرحمن", abdelaziz: "عبدالعزيز",
  abdelmoneim: "عبدالمنعم", abdelhamid: "عبدالحميد", abdo: "عبده", abdou: "عبده", gamal: "جمال", galal: "جلال", fady: "فادي",
  fadi: "فادي", fathy: "فتحي", farouk: "فاروق", mina: "مينا", mena: "مينا", george: "جورج", girgis: "جرجس", andrew: "أندرو",
  peter: "بيتر", michael: "مايكل", mikhail: "ميخائيل", kirollos: "كيرلس", kerolos: "كيرلس", bishoy: "بيشوي", marco: "ماركو",
  mark: "مارك", mario: "ماريو", john: "جون", sameer: "سمير", samir: "سمير", shady: "شادي", shadi: "شادي", seif: "سيف", saif: "سيف",
  marwan: "مروان", hamza: "حمزة", anas: "أنس", adham: "أدهم", hazem: "حازم", hatem: "حاتم", helmy: "حلمي", kamal: "كمال",
  maged: "ماجد", majed: "ماجد", mamdouh: "ممدوح", morad: "مراد", mourad: "مراد", raafat: "رأفت", tawfik: "توفيق", zakaria: "زكريا",
  nour: "نور", noor: "نور", sara: "سارة", sarah: "سارة", mariam: "مريم", maryam: "مريم", mariem: "مريم",
  mona: "منى", nada: "ندى", nadia: "نادية", noha: "نهى", nesma: "نسمة", nermeen: "نرمين", nermin: "نرمين",
  heba: "هبة", hend: "هند", hind: "هند", dina: "دينا", dalia: "داليا", doaa: "دعاء", eman: "إيمان", iman: "إيمان",
  esraa: "إسراء", israa: "إسراء", fatma: "فاطمة", fatima: "فاطمة", aya: "آية", ayah: "آية", amira: "أميرة", amal: "أمل",
  asmaa: "أسماء", basma: "بسمة", ghada: "غادة", hala: "هالة", hanan: "حنان", laila: "ليلى", leila: "ليلى", lamia: "لمياء",
  mai: "مي", may: "مي", manar: "منار", marwa: "مروة", menna: "منة", mennatallah: "منة الله", nahla: "نهلة", nancy: "نانسي",
  nevine: "نيفين", radwa: "رضوى", rana: "رنا", randa: "راندا", reem: "ريم", rim: "ريم", rania: "رانيا", rasha: "رشا",
  salma: "سلمى", samar: "سمر", shaimaa: "شيماء", shimaa: "شيماء", shereen: "شيرين", sherine: "شيرين", soha: "سهى",
  yasmin: "ياسمين", yasmine: "ياسمين", yara: "يارا", zeinab: "زينب", zainab: "زينب", habiba: "حبيبة", farida: "فريدة",
  jana: "جنى", malak: "ملك", maha: "مها", mirna: "ميرنا", marina: "مارينا", christine: "كريستين", mary: "ماري", marian: "ماريان",
  hamed: "حامد", hamid: "حامد", amani: "أماني", khorshid: "خورشيد", moftah: "مفتاح", abdelwahab: "عبدالوهاب",
  abdelwahhab: "عبدالوهاب", abdelfattah: "عبدالفتاح", abdelaal: "عبدالعال", abdelghany: "عبدالغني", abdelkader: "عبدالقادر",
  abdelhady: "عبدالهادي", abdelsalam: "عبدالسلام", abdelhalim: "عبدالحليم", abdelkarim: "عبدالكريم", abdellatif: "عبداللطيف",
  ashour: "عاشور", attia: "عطية", atef: "عاطف", awad: "عوض", badawy: "بدوي", bakr: "بكر", darwish: "درويش", eid: "عيد",
  farag: "فرج", fawzy: "فوزي", fouad: "فؤاد", gaber: "جابر", gad: "جاد", ghanem: "غانم", hafez: "حافظ", hamdy: "حمدي",
  hamouda: "حمودة", hegazy: "حجازي", hussien: "حسين", ismail: "إسماعيل", kamel: "كامل", lotfy: "لطفي", mansour: "منصور",
  metwally: "متولي", mohsen: "محسن", morsy: "مرسي", moussa: "موسى", mousa: "موسى", naguib: "نجيب", nasser: "ناصر",
  ragab: "رجب", ramadan: "رمضان", rizk: "رزق", salah: "صلاح", saleh: "صالح", salem: "سالم", shaker: "شاكر", shawky: "شوقي",
  soliman: "سليمان", sulaiman: "سليمان", taha: "طه", wahba: "وهبة", younes: "يونس", yassin: "ياسين", zaher: "زاهر",
  zaghloul: "زغلول", abdelmalek: "عبدالملك", habib: "حبيب", hanna: "حنا", wassef: "واصف", aziz: "عزيز", gerges: "جرجس",
  el: "ال", elsayed: "السيد", elsaid: "السعيد", elshafei: "الشافعي", elmasry: "المصري", elsherif: "الشريف",
};

const PLACES: Record<string, string> = {
  cairo: "القاهرة", giza: "الجيزة", alexandria: "الإسكندرية", maadi: "المعادي", "new maadi": "المعادي الجديدة",
  zamalek: "الزمالك", heliopolis: "مصر الجديدة", "nasr city": "مدينة نصر", "new cairo": "القاهرة الجديدة",
  "fifth settlement": "التجمع الخامس", "5th settlement": "التجمع الخامس", "first settlement": "التجمع الأول",
  tagamoa: "التجمع", rehab: "الرحاب", "el rehab": "الرحاب", madinaty: "مدينتي", shorouk: "الشروق", "el shorouk": "الشروق",
  obour: "العبور", "el obour": "العبور", mokattam: "المقطم", "el mokattam": "المقطم", dokki: "الدقي", mohandessin: "المهندسين",
  mohandeseen: "المهندسين", agouza: "العجوزة", haram: "الهرم", "el haram": "الهرم", faisal: "فيصل", "6th of october": "السادس من أكتوبر",
  "6 october": "السادس من أكتوبر", october: "أكتوبر", "sheikh zayed": "الشيخ زايد", "el sheikh zayed": "الشيخ زايد", zayed: "زايد",
  "garden city": "جاردن سيتي", downtown: "وسط البلد", shubra: "شبرا", abbasia: "العباسية", "ain shams": "عين شمس",
  "new capital": "العاصمة الإدارية", "hadayek el ahram": "حدائق الأهرام", helwan: "حلوان", "katameya": "القطامية",
  "smouha": "سموحة", "sidi gaber": "سيدي جابر", "stanley": "ستانلي", "miami": "ميامي", "sporting": "سبورتنج", "gleem": "جليم",
  "manial": "المنيل", "el manial": "المنيل", "sheraton": "شيراتون", "nozha": "النزهة", "salam": "السلام", "badr": "بدر",
  "10th of ramadan": "العاشر من رمضان", "hurghada": "الغردقة", "mansoura": "المنصورة", "tanta": "طنطا", "zagazig": "الزقازيق",
  "ismailia": "الإسماعيلية", "port said": "بورسعيد", "suez": "السويس", "degla": "دجلة", "sarayat": "السرايات",
  "zahraa el maadi": "زهراء المعادي", "dar el salam": "دار السلام", "sheikh zayed city": "مدينة الشيخ زايد",
};

const WORDS: Record<string, string> = {
  street: "شارع", st: "شارع", str: "شارع", road: "طريق", rd: "طريق", avenue: "شارع", ave: "شارع", square: "ميدان", sq: "ميدان",
  building: "عمارة", bldg: "عمارة", bld: "عمارة", tower: "برج", villa: "فيلا", floor: "الدور", fl: "الدور", apartment: "شقة",
  apt: "شقة", flat: "شقة", block: "بلوك", compound: "كمبوند", district: "حي", neighborhood: "مجاورة", zone: "منطقة",
  area: "منطقة", city: "مدينة", gate: "بوابة", entrance: "مدخل", ground: "الأرضي", first: "الأول", second: "الثاني",
  third: "الثالث", fourth: "الرابع", fifth: "الخامس", sixth: "السادس", seventh: "السابع", eighth: "الثامن", ninth: "التاسع",
  tenth: "العاشر", next: "بجوار", beside: "بجوار", near: "بالقرب من", behind: "خلف", front: "أمام", opposite: "أمام",
  in: "في", of: "", the: "", to: "", and: "و", school: "مدرسة", mosque: "مسجد", church: "كنيسة", hospital: "مستشفى",
  club: "نادي", mall: "مول", pharmacy: "صيدلية", bank: "بنك", station: "محطة", metro: "مترو", university: "جامعة",
  new: "الجديدة", old: "القديمة", north: "شمال", south: "جنوب", east: "شرق", west: "غرب", main: "الرئيسي", corniche: "الكورنيش",
  phase: "المرحلة", stage: "المرحلة", "1st": "الأولى", "2nd": "الثانية", "3rd": "الثالثة", buildings: "عمارات",
  sreet: "شارع", streets: "شارع", unit: "وحدة", no: "رقم", number: "رقم", el: "ال", al: "ال",
};

/** Rough letter-by-letter Arabic for a word no list knows (the admin checks the spelling). */
function transliterate(word: string): string {
  const w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!w) return word;
  const pairs: [RegExp, string][] = [
    [/^kh/, "خ"], [/^sh/, "ش"], [/^gh/, "غ"], [/^th/, "ث"], [/^ou|^oo|^o|^u/, "و"], [/^ee|^ei|^ey|^ai|^ay/, "ي"],
    [/^aa/, "ا"], [/^ch/, "تش"], [/^ph/, "ف"], [/^b/, "ب"], [/^t/, "ت"], [/^g/, "ج"], [/^j/, "ج"], [/^h/, "ه"],
    [/^d/, "د"], [/^r/, "ر"], [/^z/, "ز"], [/^s/, "س"], [/^f/, "ف"], [/^q/, "ق"], [/^k|^c/, "ك"], [/^l/, "ل"],
    [/^m/, "م"], [/^n/, "ن"], [/^w/, "و"], [/^y/, "ي"], [/^v/, "ف"], [/^p/, "ب"], [/^x/, "كس"], [/^i/, "ي"],
    [/^a/, "ا"], [/^e/, ""],
  ];
  let rest = w;
  let out = "";
  if (/^[ae]/.test(rest)) { out = "أ"; rest = rest.slice(1); }
  else if (/^i/.test(rest)) { out = "إ"; rest = rest.slice(1); }
  else if (/^[ou]/.test(rest)) { out = "أو"; rest = rest.replace(/^(ou|oo|o|u)/, ""); }
  while (rest) {
    const p = pairs.find(([re]) => re.test(rest))!;
    const m = rest.match(p[0])![0];
    // A final "e" is pronounced in Egyptian names (e.g. "Magde"), a middle one usually isn't.
    out += m === "e" && rest.length === 1 ? "ي" : p[1];
    rest = rest.slice(m.length);
  }
  return out.replace(/(.)\1+/g, "$1") || word;
}

const tidy = (s: string) => s.replace(/\s+/g, " ").replace(/ ال /g, " ال").replace(/^ال /, "ال").trim();

const STREET = /^(street|streets|sreet|st|str|road|rd|avenue|ave|square|sq|compound|buildings|building|bldg|tower)$/;
const AFTER = /^(floor|fl|stage|phase)$/;

/** English order → Arabic order inside each comma/dash part: "Abbas St" → "St Abbas", "2nd Floor" → "Floor 2nd". */
function arabicOrder(text: string): string {
  return text
    .split(/(\s*[,،\-–]\s*)/)
    .map((part) => {
      const w = part.split(/\s+/).filter(Boolean);
      if (w.length < 2) return part;
      for (let i = 1; i < w.length; i++) {
        if (AFTER.test(w[i].toLowerCase())) [w[i - 1], w[i]] = [w[i], w[i - 1]];
      }
      const last = w.length - 1;
      if (STREET.test(w[last].toLowerCase().replace(/\./g, ""))) {
        let start = last - 1;
        while (start > 0 && !/^\d+$/.test(w[start - 1])) start--;
        w.splice(start, 0, w.pop()!);
      }
      return w.join(" ");
    })
    .join("");
}

/** Replace known place names (longest first), then known words; anything else is spelled out in Arabic letters. */
function convert(text: string, dict: Record<string, string>): string {
  let out = ` ${arabicOrder(text).toLowerCase().replace(/[,،]/g, " ، ").replace(/\./g, " ")} `;
  for (const [en, ar] of Object.entries(PLACES).sort((a, b) => b[0].length - a[0].length)) {
    out = out.replace(new RegExp(`(?<=\\s)${en.replace(/\s+/g, "[\\s-]+")}(?=\\s)`, "g"), ar);
  }
  out = out
    .split(/\s+/)
    .map((w) => {
      if (!w || /[\u0600-\u06FF]/.test(w) || /^[\d\-–/#]+$/.test(w)) return w;
      if (w in dict) return dict[w];
      const k = w.replace(/[^a-z]/g, "");
      if (k in dict) return dict[k];
      if (k.startsWith("el") && k.slice(2) in dict) return `ال${dict[k.slice(2)].replace(/^ال/, "")}`;
      if (/\d/.test(w)) return w;
      if (k.startsWith("el") && k.length > 4) return `ال${transliterate(k.slice(2))}`;
      return transliterate(w);
    })
    .join(" ");
  return tidy(out.replace(/\s+،/g, "،"));
}

export const nameToArabic = (name: string) => (/[a-z]/i.test(name) ? convert(name, NAMES) : name);
export const addressToArabic = (address: string) => (/[a-z]/i.test(address) ? convert(address, { ...WORDS, ...NAMES }) : address);
export const placeToArabic = (place: string) => (/[a-z]/i.test(place) ? convert(place, WORDS) : place);

const GOVS = new Set(["cairo", "giza", "alexandria"]);
/** The first known area named in the text (longest names first), in Arabic. */
export function areaIn(text: string): string {
  const t = ` ${text.toLowerCase().replace(/[^a-z0-9\s-]/g, " ")} `;
  for (const [en, ar] of Object.entries(PLACES).sort((a, b) => b[0].length - a[0].length)) {
    if (GOVS.has(en)) continue;
    if (new RegExp(`\\s${en.replace(/\s+/g, "[\\s-]+")}\\s`).test(t)) return ar;
  }
  return "";
}
