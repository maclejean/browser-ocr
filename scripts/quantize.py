# Usage: python3 quantize.py in.onnx out.onnx [int8 | fp16 | int8only:MatMul]
#   fp16             store large Conv/MatMul weights as float16 (+Cast)
#   int8             per-channel int8 weights (+DequantizeLinear) for Conv and MatMul
#   int8only:MatMul  int8 for MatMul weights, float16 for the rest (used for the recognition model)
# Weight-only int8 per-channel quantization: Constant fp32 weights of Conv/MatMul -> int8 initializer + DequantizeLinear.
import onnx, numpy as np, sys
from onnx import numpy_helper, helper, TensorProto
src, dst = sys.argv[1], sys.argv[2]
MODE = sys.argv[3] if len(sys.argv) > 3 else 'int8'
m = onnx.load(src); g = m.graph
consts = {n.output[0]: n for n in g.node if n.op_type == 'Constant'}
users = {}
for n in g.node:
    for i in n.input: users.setdefault(i, []).append(n)
drop = set(); newnodes = []; n_q = 0
for name, cn in consts.items():
    us = users.get(name, [])
    if not us or any(u.op_type not in ('Conv', 'MatMul') for u in us): continue
    a = numpy_helper.to_array(cn.attribute[0].t)
    if a.dtype != np.float32 or a.size < 4096: continue
    op = us[0].op_type
    if op == 'Conv' and any(u.input[1] != name for u in us): continue
    if MODE == 'fp16' or (MODE.startswith('int8only:') and op != MODE.split(':')[1]):
        g.initializer.append(numpy_helper.from_array(a.astype(np.float16), name + '_h'))
        cn.ClearField('attribute')
        newnodes.append((cn, helper.make_node('Cast', [name + '_h'], [name], to=TensorProto.FLOAT, name=name + '_cast'))); n_q += 1
        continue
    axis = 0 if op == 'Conv' else a.ndim - 1
    red = tuple(i for i in range(a.ndim) if i != axis)
    amax = np.abs(a).max(axis=red); scale = np.where(amax > 0, amax / 127.0, 1.0).astype(np.float32)
    shp = [1] * a.ndim; shp[axis] = -1
    q = np.clip(np.round(a / scale.reshape(shp)), -127, 127).astype(np.int8)
    g.initializer.extend([numpy_helper.from_array(q, name + '_q'), numpy_helper.from_array(scale, name + '_s'),
                          numpy_helper.from_array(np.zeros_like(scale, dtype=np.int8), name + '_z')])
    cn.ClearField('attribute'); drop.add(id(cn))
    newnodes.append((cn, helper.make_node('DequantizeLinear', [name + '_q', name + '_s', name + '_z'], [name], axis=axis, name=name + '_dq')))
    n_q += 1
rep = {id(c): d for c, d in newnodes}
nodes = [rep.get(id(n), n) for n in g.node]
del g.node[:]; g.node.extend(nodes)
onnx.checker.check_model(m); onnx.save(m, dst)
print('quantized', n_q)
