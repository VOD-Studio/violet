"""可以选用的换声引擎，键是对外的模型编号。

引擎是一个模块，提供 NAME、WEIGHTS、LONGEST、STEPS 和 Engine，写法见 seedvc.py。选副歌、分离、去抖动和混音由所有引擎共用。
"""

from . import seedvc

ENGINES = {"seed-vc": seedvc}
