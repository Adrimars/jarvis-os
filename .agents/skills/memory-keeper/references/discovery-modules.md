# 5-Module Deep Discovery Interview Guide

Reference guide for `memory-keeper` (Workflow 4). Use this file when running or resuming the user's structured profile discovery across multiple sessions.

## Interview Conduct & Resumption Rules

- **Language:** Conduct every question, follow-up, and synthesis in **Turkish**.
- **Resumption:** Detect progress by checking which sections of Notion `1. Core Identity` still contain `[Pending Discovery]`. Never re-ask completed modules unless the user explicitly requests a revision.
- **Pacing:** Run one module at a time. Ask **1–3 concise questions per turn** rather than dumping all questions at once. Follow up briefly when an answer is abstract (e.g., ask for a concrete example).
- **Approval Before Write:** At the end of each module, show the synthesized Turkish summary first, refine any adjustments the user requests, and only then write to Notion (`1. Core Identity` and, where specified, `2. Now (Active Context)` with `Last Reviewed: YYYY-MM-DD`).
- **Post-Discovery Sync:** Once all 5 modules are complete (or after Module 1 + Module 3 if the user wants an early sync), invoke `gemini-sync`.

---

## Module 1 — Communication & Response Constitution

**Goal:** Capture how Jarvis should talk, structure answers, explain study topics, and avoid friction.

**Target Notion Sections:**
- `1. Core Identity` → **Section 1: Communication & Response Constitution** (replace `[Pending Discovery]`)

**Turkish Question Prompts (pace 2–3 per turn):**
1. "Bir yapay zekâdan yanıt alırken en çok ne hoşuna gider — kısa ve direkt maddeler mi, yoksa bağlamı açan detaylı açıklamalar mı? Ton olarak nasıl bir denge seversin (resmi, samimi, koç gibi, meydan okuyan)?"
2. "Bir yanıtta seni en çok rahatsız eden şeyler (dealbreaker / pet peeves) nelerdir? (Örn. gereksiz övgü, aşırı uzun girişler, soru sormadan varsayım yapmak, aşırı emoji vb.)"
3. "Yeni ve karmaşık bir konuyu veya sunumu öğrenirken en hızlı hangi anlatım sırasıyla anlarsın? (Örn. Büyük Resim → Temel Mekanizma → Somut Örnek → Kısa Test, ya da doğrudan örnekten teoriye)"
4. "Fikirlerinle çelişen bir durum gördüğümde veya planında bir açık fark ettiğimde nasıl yaklaşmamı istersin? (Doğrudan uyar, alternatif sun, önce soru sor)"
5. "Günlük Türkçe konuşmada İngilizce teknik terimleri nasıl kullanalım? (Olduğu gibi bırak, ilk geçişte Türkçe karşılığını ekle, mümkün olduğunca Türkçeleştir)"

**Turkish Synthesis Format (`1. Core Identity` → Section 1):**
```markdown
- **Ton & Doğrudanlık:** <tercih edilen ton ve netlik düzeyi>
- **Yanıt Yapısı:** <tercih edilen format — maddeleme, özet-detay dengesi, uzunluk>
- **Tercih Edilen Öğrenme / Anlatım Akışı:** <adım adım standart anlatım sırası>
- **Geri Bildirim & Meydan Okuma:** <hata veya çelişki gördüğünde nasıl uyarılacağı>
- **Teknik Terim / Dil Dengesi:** <Türkçe-İngilizce teknik terim kuralı>
- **Kaçınılacaklar (Dealbreakers):** <asla yapılmaması gereken üslup/davranışlar>
```

---

## Module 2 — Character, Values & Decision-Making

**Goal:** Understand the user's core principles, stress patterns, motivation levers, and how they weigh tough choices.

**Target Notion Sections:**
- `1. Core Identity` → **Section 2: Character, Values & Decision-Making Framework** (replace `[Pending Discovery]`)

**Turkish Question Prompts (pace 2–3 per turn):**
1. "Hayatta ve işte/okulda taviz vermediğin 3–5 temel değer veya ilke nedir?"
2. "Zor bir karar verirken (örneğin zaman, kariyer, proje veya kişisel tercih) genelde hangi kriterlere göre karar verirsin? Hızlı mı karar verirsin yoksa veri toplayıp analiz etmeyi mi seversin?"
3. "Seni en çok ne motive eder ve ritmini ne bozar? Stres veya yoğun baskı altında genelde nasıl tepki verirsin (erteleme, aşırı detaycılık, hızlanma, geri çekilme)?"
4. "Kendinde fark ettiğin ve Jarvis'in nazikçe/açıkça hatırlatmasını istediğin kör noktalar veya tekrarlayan tuzaklar var mı?"
5. "Bir konuda tıkandığında senden nasıl destek görmek işine yarar? (Küçük ilk adım önerisi, seçenekleri sadeleştirme, büyük resmi hatırlatma)"

**Turkish Synthesis Format (`1. Core Identity` → Section 2):**
```markdown
- **Temel Değerler & İlkeler:** <3–5 net ilke>
- **Karar Alma Çerçevesi:** <kriterler, hız vs. analiz dengesi>
- **Motivasyon Kaynakları:** <enerji ve ivme kazandıran faktörler>
- **Stres Tepkileri & Riskli Örüntüler:** <baskı altında dikkat edilmesi gereken kalıplar>
- **Kör Noktalar & Jarvis Desteği:** <tıkanıldığında nasıl yardımcı olunacağı>
```

---

## Module 3 — Goals, Vision & Life Pillars

**Goal:** Map long-term direction into Layer 0 and current active priorities into Layer 1.

**Target Notion Sections:**
- `1. Core Identity` → **Section 3: Long-Term Vision & Core Life Pillars** (replace `[Pending Discovery]`)
- `2. Now (Active Context)` → **Active Focuses (Top 3)** & **Monthly / Weekly Goals** (update & stamp `Last Reviewed: YYYY-MM-DD`)

**Turkish Question Prompts (pace 2–3 per turn):**
1. "Önümüzdeki 1 yıl ve 3 yıl içinde 'şunu başarmış olursam kendimle gurur duyarım' dediğin ana hedefler neler? (Akademik, kariyer/teknik, kişisel gelişim)"
2. "Hayatındaki temel sütunlar (life pillars) neler ve şu an hangileri en yüksek öncelikte? (Örn. Üniversite/Akademi, Yazılım/Kariyer, Sağlık/Spor, Kişisel Projeler, Sosyal Hayat)"
3. "Şu an içinde bulunduğumuz ay ve önümüzdeki birkaç hafta için **en önemli ilk 3 odak alanın** nedir?"
4. "Bu hedeflere giderken şu an önündeki en büyük 1–2 engel veya belirsizlik nedir?"

**Turkish Synthesis Format:**
- **`1. Core Identity` → Section 3:**
```markdown
- **Temel Hayat Sütunları (Life Pillars):** <sıralı ana yaşam alanları>
- **1 Yıllık Vizyon & Kilometre Taşları:** <somut 1 yıllık hedefler>
- **3 Yıllık Yönelim:** <uzun vadeli kariyer/kişisel vizyon>
```
- **`2. Now (Active Context)` → Active Focuses & Goals:**
```markdown
*Last Reviewed: YYYY-MM-DD*
- **İlk 3 Aktif Odak:**
  1. <Odak 1>
  2. <Odak 2>
  3. <Odak 3>
- **Aktif Aylık / Haftalık Hedefler:** <şu an geçerli somut hedefler>
- **Güncel Engeller / Açık Sorular:** <varsa kısa liste>
```

---

## Module 4 — Academic & Study System

**Goal:** Capture stable learning/exam mechanics in Layer 0 and current semester courses in Layer 1.

**Target Notion Sections:**
- `1. Core Identity` → **Section 4: Learning & Academic Style** (replace `[Pending Discovery]`)
- `2. Now (Active Context)` → **Current Semester & Courses** (update & stamp `Last Reviewed: YYYY-MM-DD`)

**Turkish Question Prompts (pace 2–3 per turn):**
1. "Şu an aktif olarak aldığın dersler, çalıştığın sınavlar veya hazırladığın sunumlar neler? Hangileri senin için daha kritik veya zorlayıcı?"
2. "Bir sunum veya PDF ders notu çalışırken genelde nasıl bir yöntem izlersin? Not çıkarma, sesli tekrar, soru çözme, kavram haritası gibi yöntemlerden hangileri sende gerçekten işe yarıyor?"
3. "Sınav dönemlerinde ne kadar önceden çalışmaya başlarsın ve en çok nerede zorlanırsın (ezber, kavramsal derinlik, zaman yönetimi, pratik soru eksikliği)?"
4. "Ders materyallerini genelde nerede tutuyorsun (bilgisayar `study/` klasörü, Google Drive, Notion) ve çalışma sonrası nasıl bir tekrar sıklığı (spaced repetition) işine yarar?"

**Turkish Synthesis Format:**
- **`1. Core Identity` → Section 4:**
```markdown
- **Öğrenme & Kalıcılık Yöntemleri:** <en etkili çalışma ve hafıza teknikleri>
- **Sunum / Slayt Çalışma Tercihi:** <varsayılan derinlik, hız ve destek stili eğilimi>
- **Sınav Hazırlık Stratejisi:** <sınav öncesi rutin ve zorlanılan alanlar>
- **Tekrar (Spaced Repetition) & Materyal Akışı:** <materyal kaynakları ve tekrar aralığı tercihi>
```
- **`2. Now (Active Context)` → Current Semester & Courses:**
```markdown
*Last Reviewed: YYYY-MM-DD*
- **Aktif Dönem:** <dönem adı>
- **Dersler & Öncelikler:**
  - <Ders 1> — <öncelik / yaklaşan sınav veya sunum>
  - <Ders 2> — <öncelik / not>
```

---

## Module 5 — Daily Routines, Energy & Health

**Goal:** Capture sustainable daily rhythm and health baselines in Layer 0 and currently active habits in Layer 1.

**Target Notion Sections:**
- `1. Core Identity` → **Section 5: Baseline Routines, Energy & Health Principles** (replace `[Pending Discovery]`)
- `2. Now (Active Context)` → **Active Habits & Weekly Rhythm** (update & stamp `Last Reviewed: YYYY-MM-DD`)

**Turkish Question Prompts (pace 2–3 per turn):**
1. "İdeal ve gerçekçi uyku/uyanma saatlerin neler? Gün içinde zihinsel enerjinin en yüksek olduğu (derin odak) ve en düşük olduğu saat aralıkları hangileri?"
2. "Sabah 08:00 Telegram brifingini ve Pazar 20:00 haftalık gözden geçirme hatırlatmasını günlük ritmine nasıl oturtmak istersin? Brifingde mutlaka görmek istediğin veya gereksiz bulduğun bir şey var mı?"
3. "Sağlık, spor, beslenme veya ekran/mola dengesi konusunda takip ettiğin temel prensipler neler?"
4. "Şu an aktif olarak oturtmaya çalıştığın 1–3 günlük/haftalık alışkanlık var mı?"

**Turkish Synthesis Format:**
- **`1. Core Identity` → Section 5:**
```markdown
- **Uyku & Uyanma Penceresi:** <tipik ve hedef saat aralığı>
- **Zirve Odak Saatleri:** <derin çalışma için en verimli bloklar>
- **Düşük Enerji Saatleri:** <rutin/hafif işlere ayrılacak saatler>
- **Sağlık & Enerji Prensipleri:** <spor, mola, beslenme, dinlenme ilkeleri>
- **Haftalık Ritim:** <hafta içi/hafta sonu planlama ve dinlenme düzeni>
```
- **`2. Now (Active Context)` → Active Habits & Weekly Rhythm:**
```markdown
*Last Reviewed: YYYY-MM-DD*
- **Aktif Alışkanlıklar:** <şu an takip edilen 1–3 alışkanlık>
- **Güncel Program Kısıtları:** <varsa bu döneme özgü sabit rutin notları>
```
