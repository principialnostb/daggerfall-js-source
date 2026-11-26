"""Rear elevation of the two shingled courses of the shoulder collar.
The lateral coordinate follows the projected hide. Depth is modelled independently.
"""
from typing import NamedTuple


class Course(NamedTuple):
    top: tuple
    hem: tuple
    ridges: tuple       # X, width in the guide drawing, fullness in model units
    spread: float       # root width relative to its free edge
    crest: float        # outer relief at the free edge
    stations: tuple     # seams between adjacent groups of guard hairs
    tone: int


RUFF = Course(
    ((32,49),(103,37),(166,39),(225,53),(277,44),(348,31),(427,54)),
    ((32,189),(48,160),(62,201),(88,157),(98,176),(121,138),
     (138,203),(152,178),(171,204),(180,188),(200,224),(210,206),
     (226,262),(243,218),(253,230),(270,186),(285,205),(299,157),
     (313,176),(321,144),(346,173),(357,154),(380,190),(395,168),
     (416,213),(430,181)),
    ((63,43,3.4),(149,53,4.3),(222,46,5.5),(310,48,4.2),(394,40,3.6)), .67, 4.9,
    (32,66,108,147,179,210,244,280,322,361,396,430),4)
CROWN = Course(
    ((28,27),(101,23),(163,26),(193,34),(225,37),(255,33),(295,26),(355,21),(423,27)),
    ((28,131),(58,96),(74,110),(93,84),(108,94),(127,68),
     (146,89),(157,76),(178,120),(191,102),(206,123),(219,114),
     (227,158),(243,119),(259,130),(267,99),(284,111),(296,80),
     (310,94),(324,74),(344,98),(361,87),(381,105),(394,99),(423,131)),
    ((88,52,2.0),(177,46,3.1),(226,46,3.7),(289,40,2.6),(371,53,2.1)), .50, 6.0,
    (28,70,111,145,180,212,246,283,320,359,389,423),3)
