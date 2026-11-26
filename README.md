# 지구 지형 관측기

NOAA ETOPO 2022의 전 지구 육상 고도와 해저 수심으로 반지름을 변위시키는 WebGL 2 지구 모델입니다. 위·경도 격자에서 얻은 고도는 메시 형상과 표면 색에 모두 쓰입니다.

## 실행

최신 Chrome, Edge 또는 Safari에서 `earth.html`을 엽니다. 데이터와 셰이더가 HTML에 내장되어 있어 인터넷 연결이 필요 없습니다. 소스 파일을 수정한 뒤에는 Python 3로 실행 파일을 다시 만듭니다.

```sh
python3 tools/build.py earth.html
```

- 자전을 일시정지하거나 재생할 수 있습니다. 한 바퀴는 약 48초입니다.
- 드래그로 둘러보고 스크롤로 확대합니다. 표면을 누르면 기준구를 바탕으로 추정한 위·경도와 해당 좌표의 표본 고도가 표시됩니다.
- 지형 과장 0×는 구형 기준면을 표시합니다. 과장 배율이 달라져도 고도 색상과 수치는 유지됩니다.
- 태양 이동을 끈 뒤 방위각을 조절하면 같은 대륙 위로 낮·밤 경계를 움직일 수 있습니다.

## 구현

`earth.js`는 위·경도 격자, 정점/단편 GLSL 셰이더, 회전과 조명을 정의합니다. 정점은 평균 지구 반지름에 고도와 과장 배율을 곱한 값을 더해 이동하며, 이웃 표본 차이로 지형의 법선을 구합니다. 자전은 지구 로컬 Y축에서 계산한 뒤 상위 23.44° 기울기를 적용합니다. 태양은 별도의 방향광이며 단편마다 주변광, 확산광, Blinn–Phong 정반사를 계산합니다.

`elevation.bin.gz`는 북쪽에서 남쪽으로 이어지는 1440×720 배열(0.25° 셀 중심)입니다. 각 원소는 미터 단위의 부호 있는 리틀 엔디언 16비트 정수입니다. 경도 180° 경계에 대해 모듈러 보간하고 양극 위도는 가장자리로 제한합니다. 지형 색은 고도에서 계산한 의사색입니다.

## 고도 재생성

공개 데이터는 [NOAA NCEI ETOPO 2022](https://www.ncei.noaa.gov/products/etopo-global-relief-model)의 60″ Ice Surface GeoTIFF입니다. 이 [전 지구 원본 파일](https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO2022/data/60s/60s_surface_elev_gtif/ETOPO_2022_v1_60s_N90W180_surface.tif)에서 15×15 표본 블록을 평균내고 정수 미터로 반올림했습니다.

```sh
python3 -m pip install numpy tifffile imagecodecs
python3 tools/prepare_dem.py ETOPO_2022_v1_60s_N90W180_surface.tif elevation.bin.gz
python3 tools/build.py earth.html
```

자료 인용 · NOAA National Centers for Environmental Information (2022), ETOPO 2022 15 Arc-Second Global Relief Model. [DOI 10.25921/fd45-gt74](https://doi.org/10.25921/fd45-gt74).
