/**
 * 22 counties/cities of Taiwan matching CEC 2026-local tree-compiled.2026-local.min.json.
 */
export const COUNTIES = [
  { code: '63000', name: '臺北市', region: '六都', typeLabel: '直轄市長' },
  { code: '65000', name: '新北市', region: '六都', typeLabel: '直轄市長' },
  { code: '68000', name: '桃園市', region: '六都', typeLabel: '直轄市長' },
  { code: '66000', name: '臺中市', region: '六都', typeLabel: '直轄市長' },
  { code: '67000', name: '臺南市', region: '六都', typeLabel: '直轄市長' },
  { code: '64000', name: '高雄市', region: '六都', typeLabel: '直轄市長' },
  { code: '10017', name: '基隆市', region: '北部', typeLabel: '市長' },
  { code: '10018', name: '新竹市', region: '北部', typeLabel: '市長' },
  { code: '10004', name: '新竹縣', region: '北部', typeLabel: '縣長' },
  { code: '10002', name: '宜蘭縣', region: '北部', typeLabel: '縣長' },
  { code: '10005', name: '苗栗縣', region: '中部', typeLabel: '縣長' },
  { code: '10007', name: '彰化縣', region: '中部', typeLabel: '縣長' },
  { code: '10008', name: '南投縣', region: '中部', typeLabel: '縣長' },
  { code: '10009', name: '雲林縣', region: '中部', typeLabel: '縣長' },
  { code: '10020', name: '嘉義市', region: '南部', typeLabel: '市長' },
  { code: '10010', name: '嘉義縣', region: '南部', typeLabel: '縣長' },
  { code: '10013', name: '屏東縣', region: '南部', typeLabel: '縣長' },
  { code: '10015', name: '花蓮縣', region: '東部', typeLabel: '縣長' },
  { code: '10014', name: '臺東縣', region: '東部', typeLabel: '縣長' },
  { code: '10016', name: '澎湖縣', region: '離島', typeLabel: '縣長' },
  { code: '09020', name: '金門縣', region: '離島', typeLabel: '縣長' },
  { code: '09007', name: '連江縣', region: '離島', typeLabel: '縣長' }
];

export const COUNTY_MAP = new Map(COUNTIES.map((c) => [c.code, c]));

export const REGION_ORDER = ['六都', '北部', '中部', '南部', '東部', '離島'];
