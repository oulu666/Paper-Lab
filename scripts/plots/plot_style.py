"""Common print style for the example project's synthetic figures."""
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

def apply_nature_style():
    plt.rcParams.update({
        "font.family": "sans-serif", "font.sans-serif": ["Arial", "DejaVu Sans"],
        "font.size": 7, "xtick.labelsize": 6.5, "ytick.labelsize": 6.5,
        "axes.labelsize": 7.5, "axes.spines.top": False, "axes.spines.right": False,
        "axes.linewidth": 0.65, "axes.edgecolor": "#434957",
        "axes.labelcolor": "#212939", "xtick.color": "#394358", "ytick.color": "#394358",
        "xtick.major.width": 0.65, "ytick.major.width": 0.65, "xtick.major.size": 2.5,
        "ytick.major.size": 2.5, "xtick.direction": "out", "ytick.direction": "out",
        "legend.fontsize": 6.5, "legend.frameon": False, "pdf.fonttype": 42,
        "ps.fonttype": 42, "svg.fonttype": "none", "svg.hashsalt": "paper-lab",
    })
