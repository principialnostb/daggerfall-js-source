"""Run with python -m unittest discover -s tools/blender-live-artist -p test_comparison.py."""
from io import BytesIO
import unittest

from PIL import Image, ImageDraw

from comparison import compare_images


def rectangle(size, box):
    image = Image.new("RGBA", size)
    ImageDraw.Draw(image).rectangle(box, fill="white")
    output = BytesIO()
    image.save(output, "PNG")
    return output.getvalue()


class ComparisonTest(unittest.TestCase):
    def test_matching_landmarks_follow_crop_and_scale(self):
        a = rectangle((64, 64), (10, 12, 25, 35))
        b = rectangle((128, 128), (34, 40, 65, 87))
        panel, measurements = compare_images(
            a, b, reference_crop=[5, 5, 55, 55], current_crop=[20, 20, 110, 110],
            landmarks={"rim": {"reference": [18, 24], "current": [50, 64]}},
        )
        self.assertEqual(measurements["reference"]["bounds_px"], [10, 12, 26, 36])
        self.assertEqual(measurements["landmarks"]["rim"]["dx_height"], 0)
        self.assertEqual(measurements["landmarks"]["rim"]["dy_height"], 0)
        self.assertEqual(measurements["largest_contour_changes"], [])
        self.assertEqual(Image.open(BytesIO(panel)).size, (768, 280))

    def test_fixed_frame_retains_sideways_movement(self):
        a = rectangle((64, 64), (10, 12, 25, 35))
        b = rectangle((64, 64), (16, 12, 31, 35))
        _, measurements = compare_images(
            a, b, alignment="frame", landmarks={"rim": {"reference": [12, 15], "current": [18, 15]}},
        )
        self.assertAlmostEqual(measurements["landmarks"]["rim"]["dx_height"], 6 / 24, places=2)
        self.assertTrue(measurements["largest_contour_changes"])
        with self.assertRaisesRegex(ValueError, "matching dimensions"):
            compare_images(a, b, alignment="frame", current_crop=[1, 1, 64, 64])


if __name__ == "__main__":
    unittest.main()
