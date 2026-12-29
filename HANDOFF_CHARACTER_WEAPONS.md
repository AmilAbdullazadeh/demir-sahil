# DƏMİR SAHİL — Əsas Xarakter (`AYLA`) və Silahlar Üzrə Təhvil-Təslim (Handoff)

**Tarix**: 2026-12-29
**Mənbə söhbət**: `[previous](conversation://262f39e6-8a36-407e-b96d-d96dd5dcc788)`
**Layihə yolu**: `/home/amil-abdullayev/Desktop/Projects/demir-sahil` *(non-git workspace)*

---

## 1. Texnologiya və Mühit
- **Stack**: `TypeScript (strict)`, `Vite 8.4.6`, `Three.js 0.188.0`, `@dimforge/rapier3d-compat`, `recast-navigation`, HTML/CSS/SVG HUD, Web Audio API, `Vitest 5.1.2`.
- **Blender yoxdur** (`NO_BLENDER`). Bütün 3D silahlar `scripts/export-weapons-glb.mjs` (Node + Three.js `GLTFExporter`) ilə `.glb` formatında yaradılır, `AYLA` xarakteri isə `src/character/HeroOperatorModel.ts` + `src/character/HeroCharacterTextures.ts` daxilində prosedural PBR tekstur və heykəltəraşlıq edilmiş 3D həndəsə ilə qurulur.
- **Dev server**: `cd /home/amil-abdullayev/Desktop/Projects/demir-sahil && npm run dev` → **`http://localhost:5173/?basamak=12`** (hazırda işləyir).
- **Son yoxlama nəticələri** *(2026-12-29)*:
  - `npm run typecheck` (`tsc --noEmit`): `0` xəta
  - `npm test` (`vitest run`): **`13/13` test faylı, `75/75` test keçdi** (`267 ms`)
  - `npm run build` (`vite build`): `72` modul (`417 ms`)
  - Ölçülər: `dist` = **`9.7M`** (`< 20M`), `public/models` = **`2.5M`** (`< 2.6M`), `public/textures/weapons` = **`1.1M`**
  - `TODO`/`FIXME` axtarışı: **`ZERO_TODOS`**

---

## 2. Qəti Qaydalar və Məhdudiyyətlər
- Kod və şərhlər **ingiliscə**; UI mətnləri ([i18n.ts](file:///home/amil-abdullayev/Desktop/Projects/demir-sahil/src/config/i18n.ts)) və istifadəçi ilə ünsiyyət **azərbaycanca** (bütün fayl istinadları clickable `file://` linklərlə).
- **Zero** `TODO`/`FIXME`, boş fayl, yarımçıq funksiya, yeni npm paketi.
- **Orijinallıq və təhlükəsizlik**: xarici oyun/silah markaları, loqoları (`PB` daxil olmaqla) və real qan/zorakılıq **qadağandır**. Orijinal *DƏMİR SAHİL* emblemləri və stilizə kristal-qırmızı/qızılı taktiki effektlər istifadə olunur.
- **Qorunan testlər**: `src/__tests__/balanceAudit.test.ts`, `src/__tests__/killSystem.test.ts`, `src/__tests__/announcerQueue.test.ts`, `src/__tests__/headgear.test.ts` (heç bir balans/XP/rütbə/queue müqaviləsini sındırmamaq).
- **Büdcə**: `dist/ < 20 MB`, `public/models/ < 2.6 MB`, hədəf `~60 FPS` (`BASAMAK=12`).
- **Həll qaydası**: `vertexColors: true` olan hər Three.js həndəsəsinə `setVertexAO(...)` tətbiq edilməlidir; GLSL-də `pow(negative, ...)` və qorunmayan `atan(0.0, 0.0)` qadağandır; Dual `ARI` (`burulgan`) üçün `scale.x = -1` işlətməyin (`FOLDED_STOCK_YAW = +2.92`).

---

## 3. Hazır və Yoxlanılmış Sistemlər
- **Xəritə və Qrafika**: `DUZ ZAVODU` (70×50 m), `BASAMAK = 0..12` 12-addımlı realizm pipeline-ı, `DualSceneRenderPass`, `UnrealBloomPass`, `ColorGradingPass`, `RoomEnvironment` PMREM IBL.
- **Rütbə və Başlıq Qoruması**: 51 rütbə (`DEFAULT_STARTING_RANK` = 33, Mayor III), [headgear.ts](file:///home/amil-abdullayev/Desktop/Projects/demir-sahil/src/config/headgear.ts): `none` (`+0`), `helmet` (`+10 CAN`, Baş `-28%`), `red_beret` Mayor I+ (`+20 CAN`, Baş `-38%`).
- **6 Silah** (`public/models/*.glb`, [WeaponModels.ts](file:///home/amil-abdullayev/Desktop/Projects/demir-sahil/src/weapons/WeaponModels.ts), [ViewmodelRig.ts](file:///home/amil-abdullayev/Desktop/Projects/demir-sahil/src/weapons/ViewmodelRig.ts), [WeaponSystem.ts](file:///home/amil-abdullayev/Desktop/Projects/demir-sahil/src/weapons/WeaponSystem.ts)):
  1. **`QARĞI`** (bullpup avtomat): önə çəkilmiş `FOV 60°` görüntü, içi **100% şəffaf SVG `<mask>`-lı fırçalanmış gunmetal düzbucaqlı `1.5×` reflex optika** (qırmızı nöqtə + alt lülə parıltısı + `DS · 1.5×` vintlər), hipfire qırmızı lazer, 3-mərhələli bullpup doldurma (sol əl **palm-slap `CHK-CHAK`** bolt çəkmə).
  2. **`LEYLƏK`** (ağır sürgülü snayper): oyuqlu lülə, 5-deşikli alt daşıma körpüsü, `4×`/`8×` zoom, `Q-Q` quick-switch, deşici güllə.
  3. **`ARI` (`burulgan`)** (SMG): təkli və **`[V]` ikili (dual-wield)** rejim, qatlanan qundaq (`+2.92 rad`).
  4. **`ÇAXMAQ`** (tapança): slide blowback, sürətli doldurma.
  5. **`QARMAQ`** (Kukri): LMB/RMB combo + `KukriSlashArcRibbon` 3D qövsü.
  6. **`QUMBARA`**: çoxqatlı od kürəsi, Fresnel şok dalğası, tüstü, qəlpə və yanıq izi.
  - **5 Rəng/Skin**: `Ağ (Duz)`, `Zeytun`, `Səhra Qumu`, `Taktiki Qara`, `Çəhrayı`.
- **Kill və Matç Effektləri**:
  - Enli qırmızı fırça-zolaqlı kill bannerləri (`HEADSHOT!`, `HEAD HUNTER!`, `PARTLADI!`, `DÖYÜŞƏ HAZIR!`).
  - Mərkəz taktiki gerb damğası + alt mərkəz **metalik gümüşü seriya paneli** ([RankBadges.ts](file:///home/amil-abdullayev/Desktop/Projects/demir-sahil/src/ui/RankBadges.ts): `Star-Shield`, `Pierced Visor`, `Winged Emblem`).
  - Canlı 8-hissəli qırmızı rəqib HP zolağı (`ds-target-hp`), çox-qövslü qırmızı zərər istiqaməti (`renderDamageArcSvg`), kamera zərbə titrəməsi (`PlayerController.addDamageFlinch`), qalın sarı latın gilizlər (`TracerPool.ts`), `KillStar3D` 3D deşilmiş ulduzlar.
  - **`MATÇ NƏTİCƏSİ`**: qalib komanda yuxarıda, kəsilməyən qızılı dəfnə çələngli `QALİBLƏR!`, gümüşü `MƏĞLUBLAR` / `BƏRABƏR` (heç-heçə dəstəklənir).
  - **Audio**: ağır atəş səsləri, `44 → 18 Hz` partlayış + 6 qəlpə səsi + `< 9 m` zingilti, 7-səviyyəli `playAnnouncerSting`, 3-mərhələli `CHK-CHAK` doldurma, `playWeaponDraw`, `playPlayerWound`, `playBulletWhiz`, dərin komandir diktoru (`VoiceAnnouncer.ts`).
- **Debug Helper-lər** (`window.__DS_DEBUG`): `setBasamak`, `getBasamak`, `getStats`, `previewEndScreen`, `triggerReadyBanner`, `previewReflexAds`, `previewDamageDemo`, `previewTargetHpBar`.

---

## 4. Əsas Xarakter (`AYLA`) — Cari Vəziyyət və Növbəti Fokus
**Əsas fayllar**:
- [HeroOperatorModel.ts](file:///home/amil-abdullayev/Desktop/Projects/demir-sahil/src/character/HeroOperatorModel.ts)
- [HeroCharacterTextures.ts](file:///home/amil-abdullayev/Desktop/Projects/demir-sahil/src/character/HeroCharacterTextures.ts)
- [HeroShowcaseStage.ts](file:///home/amil-abdullayev/Desktop/Projects/demir-sahil/src/character/HeroShowcaseStage.ts)

**İstifadə olunan 50 referans şəklin yeri**:
`/home/amil-abdullayev/.gemini/antigravity/brain/262f39e6-8a36-407e-b96d-d96dd5dcc788/.user_uploaded/`
- 15 şəkil (`media_1798528950636`–`media_1798529166749`): 4 bucaq Final Render, UV Checker, Vertex Normals.
- 23 şəkil (`media_1798529281290`–`media_1798529469272`): Wireframe, Matcap, Diffuse, No Post-Processing.
- 12 şəkil (`media_1798530181741`–`media_1798530355747`): yaxın plan UV Checker, 2D Wireframe UV sheet, iki 2D Diffuse sheet, 4 yaxın plan Final Render.

**Hazırda tətbiq olunan detallar**:
- Kül-sarı qatlı qısa saç (tünd kontrast tellər), polad-mavi gözlər, sağ yanaqda diaqonal bej yara bandı, yanaq qulaqlıq qayışı, sağa əyilmiş tünd bordo beret + orijinal qızılı nişan (həmçinin `helmet` və `none` dəstəklənir).
- Qum-xaki xəz yaxa, açıq önlü **woodland kamuflyaj bolero gödəkçə**, kərpic-qırmızı romb-sırıqlı açıq-V qısa top + tünd üfüqi sinə qayışı + qabırğalı tünd alt rezin, göbək izli açıq bel.
- Zeytun dirsək yamağı, qabırğalı xaki-qəhvəyi trikotaj bilək manjeti, qara barmaqsız taktiki əlcək.
- Solğun mavi cins şort, tünd qəhvəyi dəri kəmər + mərkəzi arxa geniş zeytun cib və yan ciblər.
- Arxada kompakt zeytun taktiki bel çantası (2 alt qapaqlı cib, 4 latın knopka, 2 şaquli qayış, üst tutacaq və **orijinal DƏMİR SAHİL patch**).
- Asimmetrik ayaqlar: sağ budda açıq dəri + zeytun tapança qoburu (2 qayış), sol ayaqda yarı-şəffaf tünd qəhvəyi corab + qara krujeva kənarı + şaquli bağlayıcı qayış.
- Dizə qədər zeytun-qəhvəyi bağlamalı, **~4.6 sm blok dabanlı** hərbi çəkmələr (`minY = 0.000` səviyyəsində oturdulub).

### Həll olunmalı 3 vizual tikiş (son canlı screenshotlarda aşkarlanıb)
1. **Sağ dizdə üfüqi dəri tonu fərqi** (`HeroCharacterTextures.ts` → `createBodySkinMap()`): şaquli gradient (`#e3baa1 → #c49279`) budun aşağısı ilə baldırın yuxarısı arasında xətt yaradır. Həll: `bodySkinMap`-i şaquli bərabər (`#dfb49a`, yalnız yumşaq radial ton fərqləri ilə) etmək və diz sərhədində vertex AO-nu bərabərləşdirmək.
2. **Sol ayaq corabında dizdən aşağı qəfil tündləşmə** (`HeroOperatorModel.ts` → `calf-stocking-left` / `darkStockingKneeMat`): `0x3b2821` çox tünddür, `thigh-stocking-left` isə isti yarı-şəffaf qəhvəyidir. Həll: `darkStockingKneeMat` rəngini `#7b5e50` tonuna uyğunlaşdırmaq.
3. **Çiyin qolu qapaqları və xəz yaxa/saç kontrastı** (`HeroOperatorModel.ts` & `HeroCharacterTextures.ts`): `sleeve-upper-*` qol başları xəz yaxanın yanında bir az qabarıq görünür. Həll: yuxarı qapağı aşağı salmaq (`y: 0.032 → 0.016`), çiyin pivotunu azca içəri çəkmək (`0.168 → 0.154`), `furCollarMap`-i bir az tündləşdirmək (`#87714d`) və sarı saçda kölgə/parıltı kontrastını artırmaq.

---

## 5. Son Yoxlanılmış Ekran Görüntüləri
- **AYLA Ön 3/4**: [step_113_shot_1_shot1_ayla_front.png](file:///home/amil-abdullayev/.gemini/antigravity/brain/6d32d292-e41f-4249-b6dc-33b853b88f35/browser_sandbox/screenshots/step_113_shot_1_shot1_ayla_front.png)
- **AYLA Arxa 3/4**: [step_130_shot_1_shot2_ayla_back.png](file:///home/amil-abdullayev/.gemini/antigravity/brain/6d32d292-e41f-4249-b6dc-33b853b88f35/browser_sandbox/screenshots/step_130_shot_1_shot2_ayla_back.png)
- **AYLA Yaxın Plan**: [step_142_shot_1_shot3_ayla_closeup.png](file:///home/amil-abdullayev/.gemini/antigravity/brain/6d32d292-e41f-4249-b6dc-33b853b88f35/browser_sandbox/screenshots/step_142_shot_1_shot3_ayla_closeup.png)
- **Şəffaf `QARĞI` `1.5×` Reflex Optika + 8-Hissəli HP Zolağı**: [screenshot.png](file:///tmp/chrome-devtools-mcp-mJYcFp/screenshot.png)

## 6. Növbəti Söhbətdə Məsləhət Görülən Addımlar
1. Yuxarıdakı 3 `AYLA` vizual tikişini düzəldib ön/arxa/yan/yaxın plan screenshotlarını yenidən yoxlamaq (və `helmet` + `none` rejimləri ilə silah tutuşlarını gözdən keçirmək).
2. Silahlar üzrə istifadəçinin istədiyi əlavə yaxşılaşdırmaları (detal, animasiya, skin, `QARĞI` / `LEYLƏK` / `ARI` / `ÇAXMAQ` / `QARMAQ` / `QUMBARA`) aparmaq.
