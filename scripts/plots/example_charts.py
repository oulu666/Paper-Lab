"""Run from anywhere. All values are from the synthetic tutorial CSVs."""
import os
os.environ.setdefault("SOURCE_DATE_EPOCH", "1704067200")
import csv
from pathlib import Path
from plot_style import plt, apply_nature_style
import numpy as np
from PIL import Image
from matplotlib.ticker import FixedLocator

ROOT = Path(__file__).resolve().parents[2]
INPUT = ROOT / "example" / "data"
OUTPUT = ROOT / "example" / "figures"
PREVIEWS = ROOT / ".work" / "charts"
BLUE, SLATE = "#204CC9", "#7B8498"
for folder in [OUTPUT, PREVIEWS]:
    folder.mkdir(exist_ok=True, parents=True)
apply_nature_style()

def read(name, fields):
    with (INPUT / (name + ".csv")).open(encoding="utf8") as f:
        rows = list(csv.DictReader(f))
    values = np.array([[float(row[k]) for row in rows] for k in fields])
    assert np.isfinite(values).all()
    return values

def frame():
    fig, ax = plt.subplots(figsize=(89 / 25.4, 53 / 25.4), layout="constrained")
    fig.get_layout_engine().set(w_pad=0.055, h_pad=0.055)
    ax.set_axisbelow(True)
    ax.grid(axis="y", color="#8792AB", linewidth=.4, alpha=.25, dashes=[3,3])
    return fig, ax

def emit(name, fig):
    fig.align_ylabels()
    fig.align_xlabels()
    fig.savefig(OUTPUT / (name + ".pdf"), metadata={"Creator": "Paper Lab demo"})
    fig.savefig(PREVIEWS / (name + ".svg"))
    png = PREVIEWS / (name + ".png")
    fig.savefig(png, dpi=600)
    plt.close(fig)
    im = Image.open(png)
    pix = np.asarray(im.convert("RGB"))
    y,x = np.where(pix.min(axis=2)<228)
    margins = (x.min(),y.min(),im.width-x.max()-1,im.height-y.max()-1)
    assert min(margins) >= 4 and im.info["dpi"][0] > 599
    assert abs(im.width / 600 * 25.4 - 89) < .1
    assert np.ptp(x) * np.ptp(y) / (im.width * im.height) > .65
    pdf = (OUTPUT / (name + ".pdf")).read_bytes()
    assert b"/Subtype /Type3" not in pdf and b"/FontFile2" in pdf
    assert png.stat().st_size > 10240 and (PREVIEWS / (name + ".svg")).stat().st_size > 10240
    print(name, im.size, im.info['dpi'], margins, len(pdf))

for name,src,cols,unit,ticks,loc in [
    ("accuracy", "depth", ["depth", "adaptive_accuracy", "fixed_accuracy"], "Accuracy (%)", [70,74,78,82,86], "lower right"),
    ("latency", "latency", ["depth", "adaptive_ms", "fixed_ms"], "Mean latency (ms)", [40,60,80,100,120,140], "upper left")
]:
    x,y,z = read(src,cols)
    fig,ax = frame()
    ax.plot(x,y, "-o", color=BLUE, linewidth=1.45, markersize=3.9, markeredgewidth=.55, markeredgecolor="white", label="Adaptive Router")
    ax.plot(x,z, "--s", color=SLATE, linewidth=1, markersize=3, markeredgewidth=.95, markerfacecolor="white", label="Fixed Depth")
    ax.set(xlabel="Retrieval depth (maximum $K$)", ylabel=unit, xlim=(.7,8.55), ylim=(ticks[0],ticks[-1]+(3.8 if name=="accuracy" else 6)))
    ax.xaxis.set_major_locator(FixedLocator(x))
    ax.yaxis.set_major_locator(FixedLocator(ticks))
    ax.annotate(("%.1f%%" % y[-1]) if name=="accuracy" else ("%g ms" % y[-1]), (x[-1],y[-1]),
        xytext=(0,5 if name=="accuracy" else -10), textcoords="offset points", ha="center", color=BLUE, fontsize=7, weight="bold")
    ax.legend(loc=loc, borderaxespad=.5, handlelength=2, labelspacing=.55)
    emit(name,fig)

fig,ax = frame()
readings,totals = read("results", ["mean_passages","total"])
depths = read("depth", ["fixed_read"])[0]
ys = np.array([*readings,np.average(readings,weights=totals)])
for i,y in enumerate(ys):
    ax.plot([y,depths[-1]],[i,i],linewidth=1.2,color="#C7D1E5")
    ax.scatter([y],[i],s=26,color=BLUE,label="Adaptive Router" if not i else None,zorder=4)
    ax.scatter([depths[-1]],[i],s=23,marker="s",facecolors="white",edgecolors=SLATE,label="Fixed Depth" if not i else None,zorder=4)
    ax.annotate("%g"%y,(y,i),xytext=(-8,-2),textcoords="offset points",ha="right",color=BLUE)
ax.set_yticks(range(3),["Natural Questions","TriviaQA","Pooled"])
ax.set(xlabel="Mean passages read per question",xlim=(2,9),ylim=(2.65,-.55))
ax.legend(loc="lower center",bbox_to_anchor=(.5,1.015),ncol=2)
emit("cost",fig)
