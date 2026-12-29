import matplotlib.pyplot as plt
import matplotlib.dates as mdates
from datetime import datetime, timedelta
import numpy as np
import os
from download_stats import get_download_data

# 确保输出目录存在
output_dir = "./miscellaneous"
if not os.path.exists(output_dir):
    os.makedirs(output_dir)

# 设置matplotlib为非交互式模式
plt.switch_backend("Agg")

# 设置样式
plt.style.use("seaborn-v0_8")
plt.rcParams["font.sans-serif"] = ["Noto Sans CJK SC", "WenQuanYi Zen Hei", "PingFang SC", "Microsoft YaHei", "Arial Unicode MS"]
plt.rcParams["axes.unicode_minus"] = False

# 自动拉取 GitHub Release 下载数，失败时回退到本地缓存。
data = get_download_data()

# --- [修改 1] 动态获取当前日期并追加到数据末尾 ---
current_date_str = datetime.now().strftime("%Y-%m-%d")
data.append((current_date_str, 0, "unreleased"))

# --- 1. 数据处理 ---
dates_plot = [datetime.strptime(d[0], "%Y-%m-%d") for d in data]
downloads_raw = [d[1] for d in data]
versions_plot = [d[2] for d in data]

cumulative_downloads_plot = [0] 
current_total = 0

for i in range(len(downloads_raw) - 1):
    current_total += downloads_raw[i]
    cumulative_downloads_plot.append(current_total)

major_dates = []
major_cum_downloads = []
for i, ver in enumerate(versions_plot):
    if ver.endswith('.0'):
        major_dates.append(dates_plot[i])
        major_cum_downloads.append(cumulative_downloads_plot[i])

# --- 2. 绘图 ---
fig, ax = plt.subplots(figsize=(14, 8))

# A. 连线 (含最新当前日期)
# ax.plot(dates_plot, cumulative_downloads_plot, '-', linewidth=2, color='#2E86AB', label='累计下载量', zorder=1)
ax.plot(dates_plot, cumulative_downloads_plot, '-', linewidth=2, color='#2E86AB', zorder=1)
# B. 黑点 (仅大版本)
ax.plot(major_dates, major_cum_downloads, 'o', markersize=5,
        color='#2E86AB', markerfacecolor='black', markeredgecolor='black', zorder=2)

ax.fill_between(dates_plot, cumulative_downloads_plot, alpha=0.2, color='#2E86AB')

# --- 3. 装饰与布局 ---
ax.set_title('Total downloads trend', fontsize=18, fontweight='bold', pad=20)
ax.set_ylabel('total downloads', fontsize=14)
ax.xaxis.set_major_formatter(mdates.DateFormatter('%Y-%m'))
ax.xaxis.set_major_locator(mdates.MonthLocator(interval=1))
plt.xticks(rotation=45, ha='right')
ax.grid(True, linestyle='--', alpha=0.6)
#ax.legend(loc='upper left', fontsize=12)

# --- 纵坐标拓展：最大值 + 1000 ---
max_val = cumulative_downloads_plot[-1]
ax.set_ylim(bottom=0, top=max_val + 1000)

# --- 横坐标拓展：右侧留白一个月 (30天) ---
start_date = dates_plot[0]
end_date = dates_plot[-1] # 这里已经是当前日期了
ax.set_xlim(left=start_date - timedelta(days=5),
            right=end_date + timedelta(days=32))

plt.tight_layout()

# 用最终布局中的文字边界检测碰撞，将拥挤的标签逐层向上错开。
fig.canvas.draw()
renderer = fig.canvas.get_renderer()
label_bounds = []
label_gap = renderer.points_to_pixels(3)
for date, count, version in zip(dates_plot, cumulative_downloads_plot, versions_plot):
    if not version.endswith('.0'):
        continue

    offset = 8
    label = ax.annotate(version, xy=(date, count), xytext=(0, offset),
                        textcoords='offset points', fontsize=10, color='#333333',
                        ha='center', va='bottom', zorder=4)
    text_bounds = label.get_window_extent(renderer)
    horizontal_shift = (max(0, ax.bbox.x0 + label_gap - text_bounds.x0)
                        - max(0, text_bounds.x1 - ax.bbox.x1 + label_gap))
    horizontal_offset = horizontal_shift / renderer.points_to_pixels(1)
    label.set_position((horizontal_offset, offset))
    bounds = label.get_window_extent(renderer).padded(label_gap)
    while any(bounds.overlaps(previous) for previous in label_bounds):
        offset += 16
        label.set_position((horizontal_offset, offset))
        bounds = label.get_window_extent(renderer).padded(label_gap)
    label_bounds.append(bounds)

    if offset > 8 or horizontal_offset:
        ax.annotate('', xy=(date, count), xytext=(horizontal_offset, offset),
                    textcoords='offset points', zorder=3,
                    arrowprops={'arrowstyle': '-', 'color': '#666666',
                                'linewidth': 0.7, 'shrinkA': 3, 'shrinkB': 3})

plt.savefig('./miscellaneous/cumulative_downloads_trend.png', dpi=150, bbox_inches='tight')
