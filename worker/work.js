// Words from sheet metal work, CAD/CAM and office IT for the second check, one per line:
// word: meaning. Only general industry words belong here: this repository is public.
//
// Checked 2026-12-27 against glossaries by ipros.com (blanking), kousakukikai-blog.com,
// cad-kenkyujo.com and renue.co.jp (sheet metal), the Creo pages of ptc.com and metalix.net (cncKad, AutoNest).

export const WORK = `
板金: sheet metal
板厚, 厚み, t: thickness; t1.6: 1.6 mm thick
展開, 展開図: flat pattern (the part before bending)
曲げ: bend; 曲げ戻し: bend back; 曲げ線: bend line
内R / 外R: inside / outside bend radius
曲げ伸び, 伸び値: bend allowance; K係数, Y係数: K-factor, Y-factor
V幅: die opening (V width); ヤゲン: V-die
ヘミング: hem; Z曲げ, 段曲げ: offset bend
抜き, 抜く: to punch or cut out; ブランク: blank
タレパン: turret punch press; ベンダー: press brake; シャーリング: shear
金型: tooling, die; パンチ: punch; ダイ: die
追い抜き, ニブリング: nibbling
ネスティング: nesting; 定尺: standard-size sheet; 端材: offcut; 歩留まり: material yield
ミクロジョイント, ミクロ: micro-joint; 共通切断, 共切り: common-line cutting
さん幅: web width between cut parts
バカ穴, キリ穴: clearance hole; 長穴: slotted hole; 下穴: pilot hole; めくら穴, 止まり穴: blind hole; 通し穴: through hole
タップ: threaded hole, tap; バーリング: burring (extruded hole); 皿もみ: countersink; ザグリ: counterbore
バリ, カエリ: burr; バリ取り: deburring; 面取り: chamfer; 糸面: tiny edge break; C面: 45-degree chamfer
半抜き, ハーフパンチ: half-shear; ダボ: locating dimple; ノックアウト: knockout
逃げ, リリーフ: relief; ぬすみ: relief cut
カシメ: clinching; 圧入: press fit; スポット: spot weld; ナメ付け: fusion weld without filler
ケガキ: scribing; 現合: fitted on site; 現物: the actual part; 面一, ツライチ: flush
公差: tolerance; プラマイ: plus or minus; はめあい: fit; ガタ: play, looseness
図番: drawing number; 品番: part number; 版, リビジョン: revision; 員数: quantity per assembly; 部品表: BOM
SPCC, SECC, SUS (サス), アルミ, ボンデ: names of sheet materials, keep the code; ステン: stainless steel
段取り: setup; 工数: work hours; 納期: due date; 手直し: rework; おしゃか, オシャカ: scrap, a ruined part
検図: drawing check; 出図: drawing release; バラす, バラ図: to detail single parts, part drawing
Creo (クレオ), cncKad (シーエヌシーキャド), AutoNest (オートネスト), Excel (エクセル): software names, keep them
Creo: フィーチャー feature, 再生 regenerate, 拘束 constraint, 参照 reference, 押し出し extrude, アセンブリ, アセン assembly
NCデータ, プログラム: NC program; ポスト: post-processor; 割り付け: tool assignment or layout; DNC: sending programs to the machine
チェックリスト: checklist; 関数: formula; セル: cell; プルダウン: drop-down list; 列: column; 行: row
サーバー, 鯖: server; 落ちる: to go down, to crash; 固まる: to freeze; 立ち上げる: to start up; 再起動: restart
回線: line, connection; 疎通: connectivity; つながらない: cannot connect; ハブ: switch, hub; 共有フォルダ: shared folder; 権限: permissions
`.trim();

export const FACTS = `Facts: at work a wrong number or a missed "not" causes real damage, so listen to these twice.
- Write numbers as digits, exactly as heard, with their unit: コンマ2 is 0.2, 1点6 is 1.6, プラマイ0.1 is ±0.1, 8.5パイ is 8.5 mm in diameter (φ8.5). Never convert, round or complete a number. In speech, 1 (いち), 7 (しち) and 8 (はち), and 50 and 15, are easily mixed up.
- Keep part numbers, drawing numbers, thread sizes (M5) and material codes (SUS304, SPCC) unchanged.
- Check the end of every Japanese sentence for a negation: しない, してない, しなくていい (no need to), しないで (do not), しないといけない (must), じゃなくて (not this but that), まだ (not yet). しないといけない and しなきゃ are not negative.
- When you cannot clearly hear a number, a code or whether something is negative, mark it as a guess with double square brackets. Never decide silently.`;
