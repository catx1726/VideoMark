# 调研：视频拆解/拉片工具竞品盘点（Analysis Mode 定位验证）

**日期**: 2026-12-20
**问题**: 「播放中按电影分析框架多维打标 + 镜头卡聚合」是否有人做过？
**结论**: **该组合未见完全重合实现**。最热的中文同类是「拉片笔记」（⭐844），但走 AI 后置拆解 + 本地文件路线；与我们「扩展内实时人工打标」互补不冲突。

## 调研方法

- GitHub API 检索：film/拉片/shot-by-shot/video annotation 相关关键词（2026-12-20）
- 对候选仓库 README 逐个核验形态（扩展/桌面/Web 应用）与方法（人工实时/AI 后置）
- Bing/DDG 网页检索（中文浏览器插件生态，信噪比低，仅作辅助）

## 竞品清单

| 项目 | ⭐ | 形态 | 方法 | 与本功能的关系 |
| :--- | :--- | :--- | :--- | :--- |
| [bkingfilm/lapian-notes](https://github.com/bkingfilm/lapian-notes)（拉片笔记） | 844 | 本地文件导入 + Node 本地服务 + 浏览器 UI（**非扩展**） | **AI 后置**：按秒抽帧打 ZIP 给任意 AI → 导回 JSON 生成分析 | **最接近的中文对手**。产出物为剧情泳道时间轴/结构树/情绪曲线（叙事维度）；段落深拆可到镜头级「视听手法」。差异：需导入影片文件、依赖 AI、无人值守拆解，非播放中实时打标；无《电影艺术》式维度模板；无镜头卡概念 |
| [FilmColors/VIAN](https://github.com/FilmColors/VIAN)（巴塞尔大学） | 36 | 桌面 Python 应用 | 人工标注 | 学术项目（EU FilmColors），**专攻胶片色彩**标注/可视化。单维度，非通用框架 |
| [oaubert/advene](https://github.com/oaubert/advene) | 38 | 桌面 Python 应用 | 人工标注 | 学术 hypervideo 制作/电影分析教学（法语社区活跃）。结构化 schema 标注能力强但重，学习曲线陡，非扩展形态 |
| [pelpeljak-creator/viral-video-analyzer](https://github.com/pelpeljak-creator/viral-video-analyzer) | 176 | 桌面/脚本（抖音向） | AI 后置 | 「爆款短视频拉片」——AI 秒级拆解抖音视频，运营向。非实时人工打标 |
| [bonavolonta/video-annotator](https://github.com/bonavolonta/video-annotator) | 0 | 浏览器 Web 应用（非扩展） | 人工标注 | 形态最接近的 OSS：时间点/IN-OUT 区间 + 文本注释 + CSV 导出，支持本地视频与 YouTube（卡基大学教学项目）。差异：自由文本无维度框架、无聚合镜头卡、非扩展（不能在任意网页视频里直接用） |
| [RinKokawa/Shot-Analysis-Tool](https://github.com/RinKokawa/Shot-Analysis-Tool) | 0 | Web（Vue） | 人工 | shot-by-shot breakdown 小工具，无生态 |
| thirdeye-media/mediafile-it | 0 | 本地 | AI 对话式 | 看片聊天 → AI 生成结构化 CSV 编目。档案管理向 |
| researchfilm/video-layouter | 0 | Web | 人工 | 抽帧拼时间轴长图，供对比/手写标注 |
| VanGong1999/skills | 61 | AI prompt 集 | — | 短剧剧本拉片分析提示词，非软件 |

通用层（概念相邻但定位不同）：**ELAN**（MPI，多层级视频标注，语言学/多模态研究主流工具）、**Cinemetrics**（镜头长度统计的定量电影风格学网站）、**Shotdeck**（商业镜头参考图库）、Frame.io 类（审片评论，非分析框架）。

Chrome Web Store 未检索到「电影维度模板打标」类扩展（中文插件生态检索信噪比过高，未穷尽；以 GitHub 未命中 + 各竞品均非扩展形态为佐证）。

## 差分定位（本功能独特性）

1. **载体**：唯一以浏览器扩展形态支持「任意网页视频/直播」（YouTube/B站/抖音即开即用）；对手全部要求导入本地文件或是重桌面应用
2. **方法**：人工实时快捷键打标（不打断观看、零 AI 依赖、零上传）vs 对手的 AI 后置批处理或重型人工标注环境
3. **框架**：《电影艺术》三层维度模板（域→类别→细目，可 JSON 导入导出）——对手或单维度（VIAN 色彩/拉片笔记叙事）或自由文本（video-annotator）
4. **镜头卡**：时间邻近 + 共享域的多维打点自动聚合为镜头卡——未见任何对手有等价机制
5. **数据通路**：打标产物进入既有标签体系/收藏/搜索/Markdown 导出/同步全链路，非孤立工具

## 机会与风险

- **需求验证**：拉片笔记 2026-07 发布即 ⭐844（2500+ Discord 成员），证明中文「系统拉片」需求真实且在涨——本功能方向正确
- **路线互补**：对手验证了 AI 路线，我们占据「轻量人工 + 扩展原生」生态位；两者用户画像重叠（想学电影语言的创作者）
- **可借鉴**（Roadmap 候选）：泳道时间轴可视化、观众情绪曲线、按维度统计面板、导出分享长图（拉片笔记已验证受欢迎的产出形态）
- **风险**：若对手后续做浏览器版/扩展版并叠加其 AI 优势，先发窗口有限；本功能已有的差异化（模板框架 + 镜头卡 + 存量标签体系整合）应尽快随商店发布占位

## 关联

- 功能实现：PR #12（Issue #11），Spec `docs/superpowers/specs/2026-12-20-analysis-mode-design.md`
- Roadmap 关联条目：§3 导出格式扩展（Obsidian/章节格式——可与「拉片笔记」式产出对标）
