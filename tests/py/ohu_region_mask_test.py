import importlib.util, numpy as np, sys
spec=importlib.util.spec_from_file_location("ohu",sys.argv[1])
m=importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
a=np.random.rand(7,9).astype(np.float32)
assert np.allclose(m._box_sum(a,2,1),[[a[i,max(0,j-2):j+3].sum() for j in range(9)] for i in range(7)],atol=1e-5)
H,W=200,300; seg=np.zeros((H,W,3),np.uint8)
seg[:100]=(120,120,120); seg[104:]=(80,50,50)
for i,t in enumerate(np.linspace(0,1,4)): seg[100+i]=((1-t)*np.array([120,120,120])+t*np.array([80,50,50])).astype(np.uint8)
seg[150:152,50:52]=(224,5,255); seg[160:200,200:300]=(224,5,255)
hard,soft,cov=m.region_mask_np(seg,m.REGION_COLORS["floor"])
checks={
 "바닥 안 작은 점 구멍 메움": hard[150,50]==1,
 "가구 블록은 바닥 아님": hard[180,250]==0,
 "바닥 안쪽 1": hard[180,150]==1 and soft[180,150]==1,
 "벽은 바닥 아님": hard[50,150]==0,
 "경계는 부드럽게": 0<soft[98,150]<1,
 "멀리 벽은 0": soft[60,150]==0,
}
cab,_,cc=m.region_mask_np(seg,m.REGION_COLORS["cabinet"])
checks["2px 가구 점 노이즈 제거"]=cab[151,51]==0
checks["가구 블록 잡음"]=cab[180,250]==1
near=seg.copy(); near[120:130]=(83,52,49)
checks["비슷한 색(허용오차) 잡음"]=m.region_mask_np(near,m.REGION_COLORS["floor"])[0][125,150]==1
exact=(np.abs(near.astype(int)-[80,50,50]).max(2)==0)
checks["(비교) 정확일치 방식은 놓침"]=not exact[125,150]
for k,v in checks.items(): print("OK " if v else "FAIL", k)
print("floor %.1f%%  cabinet %.1f%%"%(cov*100,cc*100))
assert all(checks.values())
