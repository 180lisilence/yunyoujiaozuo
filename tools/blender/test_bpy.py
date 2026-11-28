import bpy
import sys

print("BLENDER_BPY_VERSION", bpy.app.version)
# -- 之后的自定义参数透传
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
print("CUSTOM_ARGV", argv)
