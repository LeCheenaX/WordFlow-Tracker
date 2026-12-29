export const currentPluginVersion = '2.4.0';

export const changelog = {
'en': 
`
### 2.4.0 updates
🔥 **Major Updates**
- Open Wordflow View from the command palette or ribbon to explore recorded writing statistics, switch views, and pin configurations for reuse.![showcase](https://github.com/user-attachments/assets/9e65ef35-7306-4a91-a65f-89de86ebae78)
- Embed Wordflow views in notes to see writing summaries, rankings, trends, and activity by day of the week alongside your journal or periodic notes.

### 2.3.2 updates
🐛 **Bug Fixes:**
- Fixed an issue where the tracker could get stuck after restarting Obsidian, causing word counts to stay at 0 and progress bars to remain empty.
- If the widget panel fails to open properly, you can now simply reopen the panel to recover, without having to restart Obsidian.

⚡ **Enhancements:**
- Clearer alerts for corrupted data: warning messages now specify which part of the record is damaged and suggest how to fix it.

### 2.3.1 updates
✨ **New Features:**
- Modified Note Recorder can now configure its own date format. 

🐛 **Bug Fixes:**
- Fixed recorder setting toggle buttons so clicking most of the button area no longer collapses the recorder unexpectedly.
- Fixed Widget settings page scrolling so settings after "Switch to this field" remain reachable.

⚡ **Enhancements:**
- ES-Lint issues as per Obsidian specifications. 

🎨 **UI Optimization:**
- Added three-column titles in recorder settings to clarify what each column represents.
- Refined the add button in recorder settings so the plus icon no longer occupies a full-row background.
- Improved recorder settings layout on mobile, including the right margin and crowded five-column controls for name, note type, content type, enable, and delete.

### 2.3.0 updates
🔥 **Major Updates:**
- Rebuilt recorder settings UI: new Property Editor, folder suggestions, and improved interaction logic for more convenient configuration experience.
- **New recorder type: Modified Note Recorder** — directly record accumulated historic edit stats into each modified note itself, ideal for tracking per-note writing progress over time. Supports metadata, bullet list, and scope folder filtering.

✨ **New Features:**
- New Property Editor in recorder settings for structured syntax editing.
- Folder auto-suggestions when configuring periodic note folders.

⚡ **Enhancements:**
- Optimized default settings for better out-of-box experience.
- Improved i18n and tooltips for newly added features.

🐛 **Fixes:**
- Fixed document word count being incorrect due to tracker not updating original words.

### 2.2.9 updates
✨ **New Features:**
- Context Management: AI can now understand changes better by:
    - Document summary: AI can generate a document summary when first indexing a note, providing better understanding of the overall document structure.
    - Document Headings: Heading tree structure can be included with AI requests for better document organization awareness.
    - File chunking: including surrounding context (sentences, paragraphs, or heading sections) around modified areas.

🎨 **UI Optimization**:
- Reorganized AI settings page: added dedicated "Context Management" section and "Advanced" section for clearer configuration.
`,
'zh-CN': 
`
### 2.4.0 更新说明
🔥 **主要更新**
- 从命令面板或功能区打开 Wordflow 视图，查看已记录的写作统计、切换视图，并固定常用配置。![展示](https://github.com/user-attachments/assets/9e65ef35-7306-4a91-a65f-89de86ebae78)
- 将 Wordflow 视图嵌入笔记，在日记或周期笔记中查看写作摘要、排行、趋势及按星期汇总的写作活动。

### 2.3.2 更新说明
🐛 **问题修复：**
- 修复了新版 Obsidian 重启后统计面板偶尔卡死、字数一直显示为 0 且进度条空白的问题。
- 统计面板加载异常时，现在只需手动关闭并重新打开该面板即可恢复，不再需要重启整个软件。

⚡ **功能强化：**
- 优化了数据异常时的弹窗提示：现在会明确指出具体是哪部分数据出了问题，并给出修复或清理建议，方便快速恢复正常统计。

### 2.3.1 更新说明
✨ **新功能：**
- 新出的 Modified Note Recorder 现在可以单独配置时间格式；。

🐛 **Bug 修复：**
- 修复 recorder 设置页面的启用/禁用按钮只有一小部分可点击，大部分区域会触发 recorder 折叠的问题。
- 修复 Widget 设置页面显示不全，到 \`Switch to this field\` 后无法继续滑动的问题。

🎨 **UI优化：**
- recorder 设置页面增加三栏 title，备注每列代表的含义。
- 优化 recorder 设置页面的 \`+\` 号按钮，使其不再占用一整行背景。
- 修复 recorder 设置页面移动端布局错乱，包括右边距相较 Obsidian 默认右边距过高，以及页面元素挤在一起的问题。

### 2.3.0 更新说明
🔥 **重大更新：**
- 重构记录器设置 UI：新增属性编辑器、文件夹路径建议，全面优化交互逻辑，配置体验更便捷。
- **新增记录器类型：修改笔记记录器（Modified Note Recorder）** — 直接将累积的历史编辑统计写入每个被修改的笔记自身，适合追踪单篇笔记的写作进度。支持 metadata、bullet list 以及作用域文件夹过滤。

✨ **新功能：**
- 新增结构化语法属性编辑器，支持可视化编辑记录语法。
- 周期笔记文件夹支持路径自动建议。

⚡ **功能增强：**
- 优化默认设置，开箱体验更佳。
- 修复新功能的国际化文案和工具提示问题。

🐛 **问题修复：**
- 修复文档字数因 tracker 未更新原文而统计错误的问题。

### 2.2.9 更新说明
✨ **新功能：**
- 上下文管理：AI 差异分析现在可以包含修改位置周围的上下文（按句子、段落或标题切片），让 AI 更准确地理解文档变更。
- 新增文档摘要生成功能：首次建立快照时，AI 可自动生成文档整体摘要，辅助后续差异分析。
- 可随 AI 请求发送文档的标题树结构，帮助 AI 理解文档的组织架构。

⚡ **功能增强：**
- 重新组织 AI 设置页面：新增「上下文管理」分区和「高级」分区，配置更清晰。
- 精简了 Widget 颜色设置的描述文字，移除了冗余选项。

🐛 **问题修复：**
- 属性别名现在能正确从 Widget 获取字段选项，而非静态列表。
`
};
