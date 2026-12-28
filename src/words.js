// Keywords of a job ad, compared with one version of the CV. Everything happens on the device.
// The list: kind | Polish wordings | English wordings. The first wording of a language is the one offered for a CV.
// Its skills follow the ESCO profiles "data analyst" and "language school teacher" and job ads seen in December 2026.
const LIST = `
t|SQL|SQL
t|Python|Python
t|Excel;MS Excel;Microsoft Excel|Excel;MS Excel;Microsoft Excel
t|Power BI;PowerBI;Microsoft Power BI|Power BI;PowerBI;Microsoft Power BI
t|Power Query|Power Query
t|Power Automate;Microsoft Power Automate|Power Automate;Microsoft Power Automate
t|Power Apps|Power Apps
t|Power Platform|Power Platform
t|DAX|DAX
t|Tableau|Tableau
t|Looker Studio;Google Data Studio|Looker Studio;Google Data Studio
t|Qlik Sense;QlikSense;QlikView|Qlik Sense;QlikSense;QlikView
t|Google Analytics;GA4|Google Analytics;GA4
t|BigQuery;Google BigQuery|BigQuery;Google BigQuery
t|Snowflake|Snowflake
t|Databricks|Databricks
t|dbt|dbt
t|Apache Airflow;Airflow|Apache Airflow;Airflow
t|Apache Spark;Spark;PySpark|Apache Spark;Spark;PySpark
t|Azure;Microsoft Azure|Azure;Microsoft Azure
t|AWS;Amazon Web Services|AWS;Amazon Web Services
t|GCP;Google Cloud|GCP;Google Cloud
t|PostgreSQL|PostgreSQL
t|MySQL|MySQL
t|pandas|pandas
t|NumPy|NumPy
t|scikit-learn|scikit-learn
t|PyTorch|PyTorch
t|TensorFlow|TensorFlow
t|Hugging Face|Hugging Face
t|LangChain|LangChain
t|Jupyter;Jupyter Notebook|Jupyter;Jupyter Notebook
t|Git|Git
t|GitHub|GitHub
t|GitHub Copilot|GitHub Copilot
t|Docker|Docker
t|Jira|Jira
t|Confluence|Confluence
t|SPSS|SPSS
t|SAS|SAS
t|Stata|Stata
t|C++|C++
t|C#|C#
t|.NET|.NET
t|Azure DevOps|Azure DevOps
t|Kubernetes|Kubernetes
t|Terraform|Terraform
t|Vertex AI|Vertex AI
t|Copilot;Microsoft Copilot|Copilot;Microsoft Copilot
t|Kanban|Kanban
t|Lean|Lean
t|Six Sigma|Six Sigma
t|PRINCE2|PRINCE2
t|JavaScript|JavaScript
t|TypeScript|TypeScript
t|VBA|VBA
t|REST API|REST API
t|API;praca z API|API;APIs;working with APIs
t|MS Office;pakiet MS Office;pakiet Office;Microsoft Office|MS Office;Microsoft Office
t|Google Workspace;Google Suite;G Suite|Google Workspace;Google Suite;G Suite
t|PowerPoint|PowerPoint
t|Canva|Canva
t|Moodle|Moodle
t|Zoom|Zoom
t|Google Meet|Google Meet
t|MS Teams;Microsoft Teams|MS Teams;Microsoft Teams
t|SAP|SAP
t|ERP;systemy ERP|ERP;ERP systems
t|CRM;systemy CRM|CRM;CRM systems
t|ChatGPT|ChatGPT
t|Claude|Claude
t|Gemini|Gemini
s|analiza danych;analityka danych|data analysis;data analytics;analysing data;analyzing data;analyze data;analyse data
s|analiza danych sprzedażowych|sales data analysis
s|analiza dużych zbiorów danych;praca z dużymi zbiorami danych;duże zbiory danych;big data|large datasets;large data sets;big data
s|wizualizacja danych;wizualizacje danych|data visualisation;data visualization
s|dashboardy;tworzenie dashboardów;pulpity menedżerskie|dashboards;building dashboards;dashboard development
s|raportowanie;tworzenie raportów;budowanie raportów;przygotowywanie raportów;raporty|reporting;reports;report writing
s|prezentacja wyników;prezentacja danych;prezentacja wniosków|presenting results;presenting findings;presentation of findings
s|prezentacje;przygotowywanie prezentacji|presentations;presentation skills
s|modelowanie danych;modele danych|data modelling;data modeling;data models
s|jakość danych;kontrola jakości danych;monitorowanie jakości danych|data quality;data quality assessment
s|czyszczenie danych|data cleaning;data cleansing
s|przetwarzanie danych|data processing
s|integracja danych|data integration
s|eksploracja danych;data mining|data mining
s|hurtownie danych;hurtownia danych|data warehouse;data warehousing;data warehouses
s|relacyjne bazy danych|relational databases
s|bazy danych|databases
s|optymalizacja zapytań SQL|SQL query optimisation;SQL query optimization
s|ETL;ETL/ELT;procesy ETL|ETL;ETL/ELT;ETL pipelines
s|potoki danych;data pipelines|data pipelines
s|Business Intelligence;BI|business intelligence;BI
s|statystyka;analiza statystyczna;metody statystyczne|statistics;statistical analysis;statistical methods
s|szeregi czasowe|time series
s|rachunek prawdopodobieństwa|probability
s|uczenie maszynowe;machine learning;ML|machine learning;ML
s|Data Science|data science
s|testy A/B;testowanie A/B|A/B testing;A/B tests
s|analityka internetowa;analityka webowa|web analytics
s|KPI;wskaźniki KPI|KPIs;KPI
s|e-commerce|e-commerce
s|performance marketing|performance marketing
s|analiza biznesowa|business analysis
s|analiza systemowa|systems analysis
s|analiza biznesowo-systemowa;analizy biznesowo-systemowe|business and systems analysis
s|modelowanie procesów biznesowych;modelowanie procesów|business process modelling;process modelling
s|przypadki użycia|use cases
s|user stories|user stories
s|low-code/no-code;low-code;no-code|low-code/no-code;low-code;no-code
s|wdrażanie rozwiązań AI;wdrażanie AI;wdrożenia AI|AI implementation;AI adoption
s|testowanie oprogramowania|software testing
s|zarządzanie produktem|product management
s|analiza kosztów|cost analysis
s|analiza procesów biznesowych;analiza procesów|business process analysis;process analysis
s|optymalizacja procesów|process improvement;process optimisation;process optimization;continuous improvement
s|migracja danych|data migration
s|mapowanie danych|data mapping
s|wymagania biznesowe|business requirements
s|specyfikacje funkcjonalne;specyfikacja funkcjonalna;wymagania funkcjonalne|functional specifications;functional requirements
s|kryteria akceptacji|acceptance criteria
s|testy akceptacyjne;UAT|user acceptance testing;UAT
s|scenariusze testowe;przypadki testowe|test scenarios;test cases
s|infrastruktura jako kod;Infrastructure as Code|infrastructure as code
s|konteneryzacja|containerisation;containerization
s|systemy rozproszone|distributed systems
s|strategia produktu;strategia rozwoju produktów|product strategy
s|przygotowywanie ofert|preparing offers
s|zamówienia publiczne|public procurement
s|sprzedaż|sales
s|planowanie sprintów|sprint planning
s|Product Owner|Product Owner
s|inżynieria danych;data engineering|data engineering
s|walidacja danych;weryfikacja danych|data validation
s|zapytania SQL;tworzenie zapytań SQL|SQL queries;writing SQL queries
s|tabele przestawne|pivot tables
s|analiza finansowa;analizy finansowe|financial analysis
s|raportowanie zarządcze|management reporting
s|budżetowanie|budgeting
s|controlling|controlling
s|programowanie obiektowe|object-oriented programming
s|programowanie|programming;coding
s|code review|code review
s|testy jednostkowe|unit tests;unit testing
s|architektura rozwiązań;projektowanie architektury|solution architecture;software architecture
s|mikroserwisy|microservices
s|monitoring|monitoring;observability
s|fine-tuning;dostrajanie modeli|fine-tuning
s|przetwarzanie mowy;rozpoznawanie mowy|speech processing;speech recognition
s|web scraping|web scraping;web crawling
s|analiza błędów|error analysis
s|analiza ryzyka;zarządzanie ryzykiem|risk analysis;risk management
s|roadmapa;roadmapa produktu|roadmap;product roadmap
s|zarządzanie backlogiem;backlog|backlog management;backlog
s|zarządzanie zespołem;prowadzenie zespołu|team leadership;leading a team;people management
s|zarządzanie priorytetami;priorytetyzacja|prioritisation;prioritization
s|badania rynku;analiza rynku;analiza konkurencji|market research;competitor analysis
s|analiza potrzeb;analiza potrzeb biznesowych;analiza wymagań|needs analysis;business needs;requirements analysis
s|obsługa klienta;kontakt z klientem|customer service;customer support
s|wdrożenia systemów;wdrażanie systemów|system implementation;implementation projects
s|specjalne potrzeby edukacyjne;pedagogika specjalna|special educational needs;special education
s|spektrum autyzmu|autism spectrum
s|praca z młodzieżą|working with teenagers
s|metoda komunikatywna|communicative approach
s|kontakt z rodzicami;współpraca z rodzicami|contact with parents;working with parents
s|dziennik elektroniczny;e-dziennik|electronic register
s|język angielski w wychowaniu przedszkolnym;nauczanie przedszkolne;Montessori|preschool teaching;Montessori
s|prognozowanie|forecasting
s|cyberbezpieczeństwo|cybersecurity
s|tłumaczenie maszynowe|machine translation
s|uczenie głębokie;deep learning|deep learning
s|widzenie komputerowe;computer vision|computer vision
s|zbieranie wymagań;definiowanie wymagań|requirements gathering
s|automatyzacja procesów;automatyzacja;usprawnianie procesów|process automation;automation
s|integracja systemów|systems integration
s|dokumentacja techniczna;dokumentacja funkcjonalna|technical documentation
s|ankiety;badania ankietowe;tworzenie ankiet|surveys;survey design
s|badania ilościowe|quantitative research
s|badania jakościowe|qualitative research
s|badania użytkowników;user research|user research
s|projektowanie eksperymentów;prowadzenie eksperymentów|experiment design;experimental design;design of experiments
s|stawianie hipotez;formułowanie hipotez;testowanie hipotez|hypothesis testing;form hypotheses
s|sztuczna inteligencja;AI|artificial intelligence;AI
s|generatywna AI;generatywna sztuczna inteligencja;Generative AI;GenAI|generative AI;GenAI
s|modele językowe;duże modele językowe;LLM;modele LLM|large language models;LLMs;LLM;language models
s|agenci AI;AI Agents|AI agents;agentic AI
s|RAG|RAG;retrieval-augmented generation
s|chatboty|chatbots
s|narzędzia AI|AI tools;AI-assisted tooling
s|ewaluacja modeli AI;ewaluacja modeli językowych;ocena modeli AI;ocena jakości rozwiązań AI;ocena odpowiedzi modeli;walidacja odpowiedzi modeli|AI model evaluation;model evaluation;LLM evaluation;AI quality evaluation;evaluation of language models
s|prompt engineering;tworzenie promptów;pisanie promptów|prompt engineering;prompt writing;writing prompts
s|oznaczanie danych;anotacja danych;etykietowanie danych;adnotacja danych|data annotation;data labelling;data labeling
s|trenowanie modeli AI;szkolenie modeli AI|AI training;LLM training;model training
s|bezpieczeństwo AI|AI safety
s|AI Governance|AI governance
s|AI Act|AI Act
s|red teaming|red teaming
s|przetwarzanie języka naturalnego;NLP|natural language processing;NLP
s|moderacja treści|content moderation
s|lokalizacja treści|localisation;localization
s|lingwistyka;językoznawstwo|linguistics
s|lingwistyka komputerowa|computational linguistics
s|analiza korpusowa|corpus analysis
s|tłumaczenia|translation
s|korekta tekstów;redakcja tekstów|proofreading;editing
s|tworzenie treści|content creation;content writing
s|RODO;ochrona danych osobowych|GDPR;data protection;data privacy
s|bezpieczeństwo danych|data security
s|zarządzanie danymi;data governance|data governance;data management
s|zarządzanie projektami;prowadzenie projektów|project management
s|zarządzanie zmianą|change management
s|prowadzenie warsztatów;warsztaty|running workshops;workshops;workshop facilitation
s|prowadzenie szkoleń;szkolenia dla pracowników|training delivery;delivering training
s|Agile;metodyki zwinne|Agile
s|Scrum|Scrum
s|nauczanie języka angielskiego;nauczanie angielskiego;prowadzenie zajęć z języka angielskiego;uczenie języka angielskiego|English teaching;teaching English;English language teaching
s|angielski biznesowy;język angielski biznesowy;Business English|Business English
s|angielski branżowy;angielski specjalistyczny|industry-specific English;English for specific purposes
s|nauczanie dorosłych;zajęcia dla dorosłych|teaching adults;adult education
s|nauczanie dzieci;zajęcia dla dzieci|teaching children;young learners
s|zajęcia indywidualne;lekcje indywidualne|one-to-one classes;one-to-one lessons;individual lessons
s|zajęcia grupowe|group classes;group lessons
s|zajęcia online;nauczanie online;lekcje online|online classes;online teaching;online lessons
s|zajęcia dydaktyczne;prowadzenie zajęć|teaching classes
s|materiały dydaktyczne;przygotowywanie materiałów;opracowywanie materiałów|teaching materials;lesson materials
s|przygotowanie do egzaminów;kursy egzaminacyjne|exam preparation
s|testy językowe;ocenianie testów;przeprowadzanie testów|language tests;language assessment
s|ocena postępów;informacja o postępach;monitorowanie postępów|progress assessment;tracking progress
s|konwersacje|conversation classes
s|metodyka nauczania;metody nauczania|teaching methods;teaching methodology
s|plany lekcji;planowanie lekcji;scenariusze zajęć|lesson plans;lesson planning
s|programy nauczania;program nauczania|curriculum development;curriculum
s|indywidualne podejście;dopasowanie do potrzeb uczniów;dopasowywanie sposobu nauczania|adapting lessons to students' needs
s|praca z dziećmi;doświadczenie w pracy z dziećmi|working with children
s|informacja zwrotna;udzielanie informacji zwrotnej|constructive feedback;giving feedback
s|wirtualne środowisko edukacyjne;platforma e-learningowa;e-learning|e-learning;virtual learning environments
c|CELTA|CELTA
c|TEFL|TEFL
c|TESOL|TESOL
c|DELTA|DELTA
c|IELTS|IELTS
c|CAE;C1 Advanced|CAE;C1 Advanced
c|CPE;C2 Proficiency|CPE;C2 Proficiency
c|certyfikat z języka polskiego;państwowy certyfikat z języka polskiego|certificate in Polish;state certificate in Polish
c|filologia angielska;filologii angielskiej|English philology;English studies
c|uprawnienia pedagogiczne;przygotowanie pedagogiczne|teaching qualification
l|język angielski;angielski|English
l|język polski;polski|Polish
l|język ukraiński;ukraiński|Ukrainian
l|język rosyjski;rosyjski|Russian
l|język niemiecki;niemiecki|German
l|język francuski;francuski|French
l|język hiszpański;hiszpański|Spanish
l|język włoski;włoski|Italian
q|analityczne myślenie;umiejętności analityczne;myślenie analityczne;zdolności analityczne|analytical thinking;analytical skills;analytical ability
q|rozwiązywanie problemów|problem solving;problem-solving
q|komunikatywność;umiejętności komunikacyjne;bardzo dobra komunikacja|communication skills;written communication
q|współpraca z biznesem;współpraca z użytkownikami biznesowymi;współpraca z interesariuszami|stakeholder management;business stakeholders
q|praca w zespole;praca zespołowa;umiejętność współpracy|teamwork;collaboration
q|samodzielność|independence;work independently
q|dbałość o szczegóły;dokładność|attention to detail;accuracy
q|budowanie relacji|building relationships;relationship building
q|kreatywność|creativity
q|cierpliwość|patience
q|odpowiedzialność|responsibility
q|proaktywność;inicjatywa|initiative;proactivity
q|organizacja pracy;organizacja czasu;organizowanie własnej pracy|time management;organisation
q|wyciąganie wniosków;formułowanie wniosków;formułowanie rekomendacji|drawing conclusions;recommendations`;

const plainLetters = (s) => s.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
// A slash joins words only in these: elsewhere "Java/Kotlin" is two.
const WORD = /(?:CI\/CD|A\/B|PL\/SQL|T\/SQL|TCP\/IP|UI\/UX|UX\/UI)(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])\.NET(?![\p{L}\p{N}])|[\p{L}\p{N}][\p{L}\p{N}+#]*(?:[-.’'&][\p{L}\p{N}+#]+)*/giu;
const words = (text) => [...text.matchAll(WORD)].map((m) => ({ raw: m[0], w: plainLetters(m[0]), at: m.index, end: m.index + m[0].length }));

// Endings of Polish and English words. Two words are one when they share a stem and each ends in one of these.
const ENDINGS = new Set(('|a|ą|e|ę|i|o|u|y|ó|em|m|ie|om|ow|ów|owi|ami|ach|ią|ię|ii|ia|iom|iow|iami|iach|ego|emu|ej|ym|ymi|ych|im|imi|ich|iej|iego|iemu|mi|ni|nia|nie|niu|niem|nej|na|ne|ny|nych|nym|nymi|nego|nemu|cie|cia|ciu|sci|sciach|sciami|iem|uje|ujemy|owal|owala|anie|ania|aniu|owanie|owania|owaniu|osc|osci|oscia|k|ki|ka|ke|ek|kow|kami|kach|kom|ce|cy|dze|dzy|g|ga|gi|ze|zy|rze|r|ry|l|le|li|la|lu|lem|lom|low|lami|lach|t|ty|ta|te|to|tu|tow|tami|tach|tom|tem|d|dy|da|du|dow|dzie|c|ci|s|es|ed|ing|d').split('|').map(plainLetters));
const SHORT = 4;
function sameWord(a, b) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < SHORT || /[\d+#/.]/.test(a + b)) return false;
  let n = 0;
  while (n < a.length && a[n] === b[n]) n++;
  const least = Math.max(4, Math.ceil(Math.max(a.length, b.length) * 0.55));
  if (n < least) return Math.min(a.length, b.length) <= 5 && n >= 3 && a.length - n <= 3 && b.length - n <= 3 && ENDINGS.has(a.slice(n)) && ENDINGS.has(b.slice(n));
  return ENDINGS.has(a.slice(n)) && ENDINGS.has(b.slice(n));
}
/** Names (SQL, Excel, CELTA) keep their letters; Polish may add an ending: Excela, Pythonie. */
const sameName = (name, w) => name === w || w === name + 's' || (name.length >= 5 && w.startsWith(name) && w.length - name.length <= 3 && ENDINGS.has(w.slice(name.length)));
const LITTLE = new Set('i,oraz,z,ze,w,we,na,do,o,od,dla,lub,and,or,of,the,a,an,in,on,for,with,to,your,our'.split(','));

const CONCEPTS = LIST.trim().split('\n').map((line, id) => {
  const [kind, pl, en] = line.split('|'), read = (s, lang) => s.split(';').map((label) => ({ label, lang, words: words(label).map((x) => x.w), names: words(label).map((x) => (kind === 't' || kind === 'c') && x.raw !== x.raw.toLowerCase() || /\p{Lu}{2}/u.test(x.raw)) }));
  const forms = [...read(pl, 'pl'), ...read(en, 'en')];
  return { id, kind, pl: read(pl, 'pl'), en: read(en, 'en'), forms };
});
// Words that are also ordinary words count only when written as the name is.
const AS_WRITTEN = new Set(['go', 'zoom', 'sas', 'claude', 'gemini', 'spark', 'delta', 'excel', 'dbt', 'rag', 'canva', 'ai', 'bi', 'english', 'polish']);

/** Polish turns an adjective and its noun round freely: "zajęcia indywidualne", "indywidualne zajęcia". */
function find(f, list, from = 0) {
  const a = findInOrder(f, list, from);
  if (f.lang !== 'pl' || f.words.length !== 2) return a;
  const b = findInOrder({ words: [...f.words].reverse(), names: [...f.names].reverse() }, list, from);
  return !a || (b && b[0] < a[0]) ? b : a;
}
/** Where a phrase stands among the words of a text: [from, to] word numbers, or null. */
function findInOrder({ words: phrase, names = [] }, list, from = 0) {
  for (let i = from; i < list.length; i++) {
    let k = 0, j = i;
    for (; j < list.length && k < phrase.length; j++) {
      if ((names[k] ? sameName : sameWord)(phrase[k], list[j].w)) { k++; continue; }
      if (k && k < phrase.length && LITTLE.has(list[j].w)) continue;
      break;
    }
    if (k === phrase.length) return [i, j - 1];
  }
  return null;
}
const written = (form, list, hit) => !form.words.some((w) => AS_WRITTEN.has(w)) || list.slice(hit[0], hit[1] + 1).some((x) => /\p{Lu}/u.test(x.raw)) || form.label === form.label.toLowerCase();

// Parts of an ad that say what the company gives, or who it is, name no skills.
const OFFERS = /^(to oferujemy|oferujemy|co oferujemy|nasza oferta|benefity|dodatkowe benefity|co zyskasz|dlaczego warto|what we offer|we offer|our offer|benefits|perks|what you get|what['’]s in it for you|why join us|o nas|o firmie|kim jesteśmy|about us|about the company|who we are|klauzula|informacja o administratorze|equal opportunit)/i;
const NEEDS = /(wymagania|oczekujemy|oczekiwania|czego szukamy|kogo szukamy|twój profil|kwalifikacje|requirements|qualifications|what we['’]re looking for|what you bring|you have|your profile|must have|wymagane|expected|technologie|technologies|tech stack)/i;
const EXTRAS = /^(mile widziane|dodatkowym atutem|atutem będzie|nice to have|optional|mile widziane:|preferred|bonus)/i;
const DUTIES = /(zakres obowiązków|obowiązki|twoje zadania|zadania|czym będziesz|responsibilities|your role|what you['’]ll do|the role|duties)/i;
const isHead = (l) => l.length < 60 && !/[;,]$/.test(l) && l.split(' ').length <= 7;

/** The lines of an ad with the weight of the part they stand in; parts without skills are left out. */
function parts(text) {
  let weight = 2, off = false, tech = false;
  const out = [];
  text.split(/\r?\n|\s[•▪●·]\s/).map((l) => l.replace(/^[^\p{L}\p{N}.]+/u, '').trim()).filter(Boolean).forEach((line, i) => {
    if (isHead(line)) {
      if (/^(technologie|technologies|tech stack|our stack|narzędzia|tools)\b/i.test(line)) { off = false; weight = 4; tech = true; return; }
      if (tech && /^(wymagane|expected|required|mile widziane|optional|nice to have)$/i.test(line)) { weight = /^(w|e|r)/i.test(line) ? 4 : 1; return; }
      if (OFFERS.test(line)) { tech = false; off = true; return; }
      if (EXTRAS.test(line)) { tech = false; off = false; weight = 1; return; }
      if (NEEDS.test(line)) { tech = false; off = false; weight = 4; return; }
      if (DUTIES.test(line)) { tech = false; off = false; weight = 3; return; }
      if (/^(o projekcie|about the project|o stanowisku)/i.test(line)) { tech = false; off = false; weight = 1; return; }
    }
    if (!off) out.push({ line, weight: /mile widzian|nice to have|would be (an advantage|a plus)|is a plus|atutem/i.test(line) ? 1 : weight, first: i === 0, tech: tech && line.split(' ').length <= 5 });
  });
  return out;
}

// Names with a capital letter that the list does not know: tools, systems, methods.
const NOT_NAMES = new Set(('b2b,k/m,m/k,k/m/x,m/f,m/f/d,k/m/n,hr,it,cv,pln,vat,uop,ceo,cto,ok,eu,ue,l4,ai,gmbh,ltd,llc,s.a,sa,zfss,ppk,rp,kpi,usa,uk,ceo,tak,nie,smart,operating system,core,to-be,as-is,out-of-the-box,agent,kit,product,products,technical project,us east coast,us,uk,solution,solutions,ai-powered,ai-assisted,system operacyjny,grupie,grupa,grupy,developer,developera,analysts,b2c,b2b4c,sos,zarzad,zarzadu,zarzadowi,cv,agd,rtv,small,large,bills,materials,tool,tools,architecture,architect,engineering,engineer,engineers,functions,service,services,search,application,applications,infrastructure,factory,concept,develop,manager,managers,team,teams,department,dzial,dzialu,bank,banku,company,firma,firmy,english,polish,product managers,studio,training,quality,platform,systems,system,multisport,mybenefit,krakow,cracow,warszawa,warsaw,wroclaw,gdansk,poznan,lodz,katowice,polska,poland,polsce,europe,europa,styczen,january,rok,ty,twoj,twoja,twoje,ci,ciebie,panstwo,klient,klienta,i,we,you,your,our,the,this,a,an,finance,controlling,security,development,cloud,data,online,b.a,b.s,min,max,np,m.in,etc,junior,senior,mid,lead,start,native,speaker,krk,h,b1,b2,b2+,c1,c2,a1,a2,poc,mvp,poc/mvp,vs').split(','));
const ASKS = /technologi|znajomo|obsług|narzędzi|korzystan|wykorzystani|system|\bnp\.|m\.in|takich jak|knowledge|experience with|familiar|proficien|such as|frameworks?|\bwith\b|\be\.g|tools|using|including|hands-on/i;
const JOINS = new Set('data,cloud,security,search,service,services,platform,engineering,architecture,studio,tools,functions,factory,application,systems,system,ai,development,solution,product'.split(','));
const OPENERS = /^(znajomosc|doswiadczenie|obsluga|praktyczn|umiejetnosc|bardzo|dobr|wiedza|knowledge|experience|good|strong|practical|proven|familiar|at|in|we|as|using|working)/;
function names(line, known, tech) {
  const list = words(line), out = [];
  // A short line of a technology list is a name whatever its letters.
  if (tech) return known.size ? [] : line.split(/\s+\/\s+|,\s*/).filter((x) => x.length > 1 && !NOT_NAMES.has(plainLetters(x)));
  const from = line.search(ASKS), long = list.filter((x) => x.raw.length > 3), titled = long.filter((x) => /^\p{Lu}/u.test(x.raw)).length > long.length / 2;
  const shouts = list.filter((x) => x.raw.length > 2 && x.raw === x.raw.toUpperCase() && /^\p{L}{6,}$/u.test(x.raw)).length > 0;
  let run = null;
  const end = () => { if (run?.good && run.fresh) out.push(run); run = null; };
  list.forEach((x, i) => {
    const gap = i ? line.slice(list[i - 1].end, x.at) : '', opens = i === 0 && !tech || /[.!?:;•]\s*$/.test(gap), next = list[i + 1];
    const raw = x.raw.replace(/['’]s$/, '').replace(/-(based|powered|assisted|owy|owe|owa|owych|owego)$/, ''), mixed = /\p{Ll}\p{Lu}|\p{Lu}{2,}|\p{Lu}\d|^\p{Lu}[+#]/u.test(raw), capital = /^\p{Lu}/u.test(raw);
    if (run && !/^\s$/.test(gap)) end();
    const w = plainLetters(raw), old = known.has(i);
    if (!(capital || mixed) || LITTLE.has(x.w) || (NOT_NAMES.has(w) && !JOINS.has(w)) || OPENERS.test(w) || (shouts && !/\p{Ll}/u.test(raw))) return end();
    // A plain capitalised word is a name only where the line speaks of knowing or using something.
    const good = !old && (mixed || (from >= 0 && x.at > from && !opens && !titled)), fresh = !old && !NOT_NAMES.has(w);
    if (run) { run.to = x.at + raw.length; run.good ||= good; run.fresh ||= fresh; run.n++; } else run = { from: x.at, to: x.at + raw.length, n: 1, good, fresh };
  });
  end();
  return out.filter((r) => r.n <= 4).map((r) => line.slice(r.from, r.to)).filter((n) => !NOT_NAMES.has(plainLetters(n)));
}

const form = (label) => { const l = words(label); return { label, words: l.map((x) => x.w), names: l.map((x) => /\p{Lu}{2}|\p{L}\d/u.test(x.raw)) }; };
// "Analityk / Analityczka danych" is met by either.
function titleForms(t) {
  const m = t.match(/^(.*?)(\p{L}+)\s*\/\s*(\p{L}+)(.*)$/u);
  return m && plainLetters(m[2]).slice(0, 4) === plainLetters(m[3]).slice(0, 4) ? [form(m[1] + m[2] + m[4]), form(m[1] + m[3] + m[4]), form(t)] : [form(t)];
}

/** The first words of an ad when they read as a job title, without (m/f) and the place. */
function jobTitle(ps) {
  const t = ps[0]?.first ? ps[0].line.replace(/\((?:[kmfnxd]\s*\/\s*)+[kmfnxd]\)|\b(?:[kmfnxd]\/)+[kmfnxd]\b/gi, '').replace(/(\s+[-–|]\s|\s*[,(]).*$/, '').replace(/\s+/g, ' ').trim() : '';
  return t && t.length <= 90 && t.split(' ').length <= 11 && !/[.;:!?]$/.test(t) ? t : '';
}

/** Keywords of an ad, the most important first: [{ label, kind, forms }]. `forms` are its other wordings. */
export function keywords(text) {
  const ps = parts(text), found = new Map(), title = jobTitle(ps), lang = adLanguage(text);
  const add = (k, make, points) => { const f = found.get(k) || { ...make(), points: 0, order: found.size }; f.points += points; found.set(k, f); };
  for (const { line, weight, first, tech } of ps) {
    const list = words(line), taken = [], known = new Set();
    // Longer wordings first, so that "data analysis" does not count inside "sales data analysis" again.
    const hits = [];
    for (const c of CONCEPTS) for (const f of c.forms) for (let hit = find(f, list); hit; hit = find(f, list, hit[0] + 1)) if (written(f, list, hit)) hits.push({ c, f, hit });
    hits.sort((a, b) => b.f.words.length - a.f.words.length || (b.f.lang === lang) - (a.f.lang === lang) || b.f.label.length - a.f.label.length);
    for (const { c, f, hit } of hits) {
      if (taken.some(([x, y]) => hit[0] >= x && hit[1] <= y)) continue;
      taken.push(hit); for (let i = hit[0]; i <= hit[1]; i++) known.add(i);
      if (first && title) continue;
      add('c' + c.id, () => ({ label: 'cl'.includes(c.kind) ? c[f.lang][0].label : f.label, kind: c.kind, forms: c.forms, concept: c.id }), weight);
    }
    if (first && title) continue;
    for (const n of names(line, known, tech, taken)) add('n' + plainLetters(n), () => ({ label: n, kind: 't', forms: [form(n)] }), weight);
  }
  const more = { t: 3, s: 2.5, c: 2, l: 1.5, q: 0 };
  const all = [...found.values()].sort((a, b) => b.points + more[b.kind] * 2 - (a.points + more[a.kind] * 2) || a.order - b.order);
  if (title) all.unshift({ label: title, kind: 'j', forms: titleForms(title), points: 99 });
  return { lang, all };
}
export const adLanguage = (text) => ((text.match(/[ąćęłńóśźż]|\b(i|oraz|w|z|na|do|lub|się)\b/gi) || []).length > (text.match(/\b(the|and|of|to|with|in|our|for)\b/gi) || []).length ? 'pl' : 'en');

/**
 * Where a keyword stands in the CV. `texts`: [{ text, where, ... }].
 * { exact, at } the ad's own wording, whatever its ending; { other, at } another wording of the same thing; or null.
 */
export function inCv(k, texts) {
  const look = (form) => { for (const t of texts) { const list = (t.words ||= words(t.text)), hit = find(form, list); if (hit) return { at: t, said: t.text.slice(list[hit[0]].at, list[hit[1]].end) }; } return null; };
  const own = form(k.label), same = look(own);
  if (same) return { exact: true, ...same };
  for (const f of k.forms) { const hit = look(f); if (hit) return { exact: false, ...hit }; }
  for (const f of k.forms) for (const t of texts) { const said = near(f, t); if (said) return { exact: false, loose: true, at: t, said }; }
  return null;
}
/** The words of a phrase close together, in any order: "zajęcia indywidualne i grupowe" has "zajęcia grupowe" in it. */
function near(f, t) {
  const list = (t.words ||= words(t.text)), need = f.words.map((w, i) => [w, f.names[i]]).filter(([w]) => !LITTLE.has(w));
  if (need.length < 2 || need.some(([w]) => /^(dan|data)/.test(w))) return ''; // "danych" stands beside too many things to mean anything
  const is = ([w, name], x) => (name ? sameName : sameWord)(w, x.w);
  for (let i = 0; i < list.length; i++) {
    if (!need.some((n) => is(n, list[i]))) continue;
    const span = list.slice(i, i + need.length + 3), at = need.map((n) => span.findIndex((x) => is(n, x)));
    if (at.includes(-1) || new Set(at).size < at.length) continue;
    const said = t.text.slice(span[0].at, span[Math.max(...at)].end);
    if (!/[.!?;:]\s/.test(said)) return said;
  }
  return '';
}

/** Usual keywords of three directions, in the language of the CV. */
const DIRECTIONS = [
  ['Data analysis', ['SQL', 'Python', 'Excel', 'Power BI', 'data analysis', 'data visualisation', 'dashboards', 'reporting', 'data quality', 'data cleaning', 'data modelling', 'databases', 'statistics', 'large datasets', 'business intelligence', 'presenting results']],
  ['AI model evaluation', ['AI model evaluation', 'large language models', 'data annotation', 'prompt engineering', 'Python', 'AI agents', 'API', 'experiment design', 'data quality', 'generative AI', 'linguistics', 'RAG', 'attention to detail', 'analytical thinking']],
  ['English teaching', ['English teaching', 'Business English', 'teaching adults', 'one-to-one classes', 'group classes', 'online classes', 'teaching materials', 'exam preparation', 'language tests', 'progress assessment', 'CELTA', 'communication skills']],
];
export const directions = (lang) => DIRECTIONS.map(([name, labels]) => ({ name, all: labels.map((l) => { const c = CONCEPTS.find((x) => x.forms.some((f) => f.lang === 'en' && f.label === l)); return { label: c[lang][0].label, kind: c.kind, forms: c.forms, concept: c.id }; }) }));
