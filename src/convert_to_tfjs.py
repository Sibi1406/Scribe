import sys, types
for _m in ("tensorflow_decision_forests", "tensorflow_hub"):
    sys.modules[_m] = types.ModuleType(_m)  # not used for our model; avoids version clashes
from tensorflowjs.converters import convert_tf_saved_model
convert_tf_saved_model(sys.argv[1], sys.argv[2])
print("converted")
