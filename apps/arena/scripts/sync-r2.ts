import { createHash, createHmac } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

interface VersionEntry {
  v: number;
  id: string;
  publishedAt: string;
  publisher: unknown;
}

interface Options {
  campaigns: string[] | null;
  latestOnly: boolean;
  includeBlind: boolean;
  dryRun: boolean;
  deleteRemote: boolean;
  stageDir: string | null;
  bucket: string;
  endpoint: string;
  concurrency: number;
  useAwsCli: boolean;
}

function parseArgs(argv: string[]): Options {
  const opts: Options = {
    campaigns: null,
    latestOnly: false,
    includeBlind: false,
    dryRun: false,
    deleteRemote: false,
    stageDir: null,
    bucket: process.env.R2_BUCKET?.trim() ?? '',
    endpoint: process.env.R2_ENDPOINT?.trim() ?? '',
    concurrency: 12,
    useAwsCli: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--latest-only') opts.latestOnly = true;
    else if (a === '--include-blind') opts.includeBlind = true;
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--delete') opts.deleteRemote = true;
    else if (a === '--aws-cli') opts.useAwsCli = true;
    else if (a === '--campaigns') opts.campaigns = (argv[++i] ?? '').split(/[\s,]+/).map(s => s.trim()).filter(Boolean);
    else if (a === '--stage-dir') opts.stageDir = argv[++i] ?? null;
    else if (a === '--bucket') opts.bucket = argv[++i] ?? '';
    else if (a === '--endpoint') opts.endpoint = argv[++i] ?? '';
    else if (a === '--concurrency') opts.concurrency = Math.max(1, Number(argv[++i] ?? 20) || 20);
    else if (a === '--help' || a === '-h') {
      console.log(`用法：tsx apps/arena/scripts/sync-r2.ts [选项]

选项：
  --campaigns <a,b>   只同步指定战役（逗号分隔；默认同步 public/campaigns/index.json 中的全部战役）
  --latest-only       每个战役只同步最新版本，并自动裁剪对应的 versions.json
  --include-blind     一并同步 blind/ 盲评资源目录（默认跳过）
  --stage-dir <dir>   将筛选后的 campaigns/ 输出到指定目录（不传则使用临时目录并在同步后清理）
  --dry-run           只统计并预览待同步内容，不执行上传
  --bucket <name>     R2 Bucket 名称（也可用环境变量 R2_BUCKET）
  --endpoint <url>    R2 S3 端点（也可用环境变量 R2_ENDPOINT，如 https://<account-id>.r2.cloudflarestorage.com）
  --concurrency <n>   原生 S3 上传并发数（默认 20）
  --aws-cli           改用本机 aws s3 sync（默认使用内置零依赖 Node S3 SigV4 上传器）
  --delete            仅 --aws-cli 时有效：同步时删除远端多余文件`);
      process.exit(0);
    } else {
      throw new Error(`未知参数：${a}（使用 --help 查看用法）`);
    }
  }
  return opts;
}

function listFiles(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) listFiles(p, out);
    else out.push(p);
  }
  return out;
}

function dirStats(dir: string): { files: number; bytes: number } {
  const files = listFiles(dir);
  let bytes = 0;
  for (const f of files) bytes += statSync(f).size;
  return { files: files.length, bytes };
}

function stageCampaigns(srcRoot: string, outRoot: string, opts: Options): { selected: string[]; summary: string[] } {
  const indexPath = join(srcRoot, 'index.json');
  if (!existsSync(indexPath)) {
    throw new Error(`未找到 ${indexPath}，请先运行 pnpm eval publish 发布至少一个战役`);
  }
  const allCampaigns = JSON.parse(readFileSync(indexPath, 'utf8')) as string[];
  const selected = opts.campaigns ? opts.campaigns : allCampaigns;
  for (const name of selected) {
    if (!existsSync(join(srcRoot, name))) {
      throw new Error(`找不到战役目录：${join(srcRoot, name)}`);
    }
  }

  const outCampaigns = join(outRoot, 'campaigns');
  rmSync(outCampaigns, { recursive: true, force: true });
  mkdirSync(outCampaigns, { recursive: true });
  writeFileSync(join(outCampaigns, 'index.json'), JSON.stringify(selected, null, 2) + '\n');

  const summary: string[] = [];
  for (const name of selected) {
    const srcDir = join(srcRoot, name);
    const dstDir = join(outCampaigns, name);
    mkdirSync(dstDir, { recursive: true });

    const versionsPath = join(srcDir, 'versions.json');
    if (!existsSync(versionsPath)) throw new Error(`缺少 ${versionsPath}`);
    const versions = JSON.parse(readFileSync(versionsPath, 'utf8')) as VersionEntry[];
    const sorted = [...versions].sort((a, b) => a.v - b.v);
    const picked = opts.latestOnly ? sorted.slice(-1) : sorted;

    writeFileSync(join(dstDir, 'versions.json'), JSON.stringify(picked, null, 2) + '\n');
    const artPath = join(srcDir, 'art.json');
    if (existsSync(artPath)) cpSync(artPath, join(dstDir, 'art.json'));

    for (const ver of picked) {
      const vName = `v${ver.v}`;
      const vSrc = join(srcDir, vName);
      if (!existsSync(vSrc)) throw new Error(`缺少版本目录：${vSrc}`);
      cpSync(vSrc, join(dstDir, vName), { recursive: true });
    }

    if (opts.includeBlind && existsSync(join(srcDir, 'blind'))) {
      cpSync(join(srcDir, 'blind'), join(dstDir, 'blind'), { recursive: true });
    }

    const st = dirStats(dstDir);
    const verLabel = picked.map(v => `v${v.v}`).join(', ');
    summary.push(`  - ${name} [${verLabel}]: ${(st.bytes / 1024 / 1024).toFixed(2)} MB (${st.files} files)`);
  }

  return { selected, summary };
}

function contentTypeOf(filePath: string): string {
  switch (extname(filePath).toLowerCase()) {
    case '.json': return 'application/json; charset=utf-8';
    case '.glb': return 'model/gltf-binary';
    case '.js': return 'application/javascript; charset=utf-8';
    case '.md': return 'text/markdown; charset=utf-8';
    case '.png': return 'image/png';
    case '.webp': return 'image/webp';
    case '.jpg':
    case '.jpeg': return 'image/jpeg';
    case '.mp3': return 'audio/mpeg';
    default: return 'application/octet-stream';
  }
}

function isShortCacheKey(key: string): boolean {
  return key === 'campaigns/index.json'
    || /^campaigns\/[^/]+\/(versions|art)\.json$/.test(key);
}

function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data).digest();
}

function encodeS3Path(key: string): string {
  return key.split('/').map(seg => encodeURIComponent(seg).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())).join('/');
}

async function s3Request(opts: {
  method: 'PUT' | 'HEAD';
  endpoint: string;
  bucket: string;
  key: string;
  accessKeyId: string;
  secretAccessKey: string;
  body?: Buffer;
  contentType?: string;
  cacheControl?: string;
}): Promise<Response> {
  const baseUrl = new URL(opts.endpoint.replace(/\/+$/, ''));
  const canonicalUri = `/${encodeURIComponent(opts.bucket)}/${encodeS3Path(opts.key)}`;
  const url = `${baseUrl.origin}${canonicalUri}`;

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const region = 'auto';
  const service = 's3';
  const payloadHash = opts.body ? sha256Hex(opts.body) : sha256Hex('');

  const headers: Record<string, string> = {
    host: baseUrl.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (opts.contentType) headers['content-type'] = opts.contentType;
  if (opts.cacheControl) headers['cache-control'] = opts.cacheControl;

  const sortedKeys = Object.keys(headers).sort();
  const canonicalHeaders = sortedKeys.map(k => `${k}:${headers[k]!.trim()}\n`).join('');
  const signedHeaders = sortedKeys.join(';');
  const canonicalRequest = [
    opts.method,
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmac(`AWS4${opts.secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, service);
  const kSigning = hmac(kService, 'aws4_request');
  const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  const fetchHeaders: Record<string, string> = {
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    Authorization: `AWS4-HMAC-SHA256 Credential=${opts.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
  if (opts.contentType) fetchHeaders['content-type'] = opts.contentType;
  if (opts.cacheControl) fetchHeaders['cache-control'] = opts.cacheControl;

  return fetch(url, {
    method: opts.method,
    headers: fetchHeaders,
    body: opts.body ? new Uint8Array(opts.body) : undefined,
  });
}

async function uploadNative(stageRoot: string, opts: Options): Promise<void> {
  const accessKeyId = process.env.AWS_ACCESS_KEY_ID?.trim() ?? '';
  const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY?.trim() ?? '';
  if (!accessKeyId || !secretAccessKey) {
    throw new Error('缺少 R2 S3 凭证：请设置环境变量 AWS_ACCESS_KEY_ID 和 AWS_SECRET_ACCESS_KEY');
  }

  const allFiles = listFiles(join(stageRoot, 'campaigns'));
  // 不可变资源先传，最后传 index.json / versions.json / art.json，避免上传中途出现新索引指向未就绪文件
  const immutableFiles: string[] = [];
  const manifestFiles: string[] = [];
  for (const f of allFiles) {
    const key = relative(stageRoot, f).replace(/\\/g, '/');
    if (isShortCacheKey(key)) manifestFiles.push(f);
    else immutableFiles.push(f);
  }
  const ordered = [...immutableFiles, ...manifestFiles];

  let uploaded = 0;
  let skipped = 0;
  let done = 0;
  const total = ordered.length;
  const startedAt = Date.now();

  const uploadOne = async (filePath: string) => {
    const key = relative(stageRoot, filePath).replace(/\\/g, '/');
    const body = readFileSync(filePath);
    const md5 = createHash('md5').update(body).digest('hex');
    const shortCache = isShortCacheKey(key);
    const cacheControl = shortCache ? 'public, max-age=60' : 'public, max-age=31536000, immutable';

    // 非索引文件若远端已存在且 ETag 匹配则跳过（带重试，避免偶发 TLS ECONNRESET 中断整批）
    if (!shortCache) {
      let headOk = false;
      for (let attempt = 1; attempt <= 5; attempt++) {
        try {
          const head = await s3Request({
            method: 'HEAD',
            endpoint: opts.endpoint,
            bucket: opts.bucket,
            key,
            accessKeyId,
            secretAccessKey,
          });
          const etag = head.headers.get('etag')?.replace(/"/g, '');
          if (head.ok && etag === md5) {
            skipped++;
            done++;
            return;
          }
          headOk = true;
          break;
        } catch {
          if (attempt < 5) await new Promise(r => setTimeout(r, 500 * attempt));
        }
      }
      if (!headOk) {
        // HEAD 多次瞬断则直接走 PUT 覆盖
      }
    }

    let lastErr: unknown;
    for (let attempt = 1; attempt <= 5; attempt++) {
      try {
        const res = await s3Request({
          method: 'PUT',
          endpoint: opts.endpoint,
          bucket: opts.bucket,
          key,
          accessKeyId,
          secretAccessKey,
          body,
          contentType: contentTypeOf(filePath),
          cacheControl,
        });
        if (!res.ok) {
          const txt = await res.text().catch(() => '');
          throw new Error(`HTTP ${res.status} ${txt.slice(0, 200)}`);
        }
        uploaded++;
        done++;
        return;
      } catch (err) {
        lastErr = err;
        if (attempt < 5) await new Promise(r => setTimeout(r, 600 * attempt));
      }
    }
    throw new Error(`上传 ${key} 失败：${(lastErr as Error).message}`);
  };

  console.log(`\n开始并发上传到 R2（${opts.bucket}，并发 ${opts.concurrency}，共 ${total} 个文件）...`);

  const runBatch = async (files: string[]) => {
    let idx = 0;
    const workers = Array.from({ length: Math.min(opts.concurrency, files.length) }, async () => {
      while (idx < files.length) {
        const cur = files[idx++]!;
        await uploadOne(cur);
        if (done % 200 === 0 || done === total) {
          const sec = ((Date.now() - startedAt) / 1000).toFixed(1);
          console.log(`  进度 ${done}/${total}（已传 ${uploaded}，跳过 ${skipped}，耗时 ${sec}s）`);
        }
      }
    });
    await Promise.all(workers);
  };

  // 两阶段：先传不可变文件，再传短缓存索引
  if (immutableFiles.length) await runBatch(immutableFiles);
  if (manifestFiles.length) await runBatch(manifestFiles);
  console.log(`\n✓ R2 同步完成：上传 ${uploaded}，跳过 ${skipped}，总耗时 ${((Date.now() - startedAt) / 1000).toFixed(1)}s。`);
}

function runAwsSync(args: string[]): void {
  const res = spawnSync('aws', args, { stdio: 'inherit' });
  if (res.error) {
    throw new Error(`执行 aws 命令失败：${res.error.message}。请确认已安装 AWS CLI v2 或去掉 --aws-cli 使用内置上传器。`);
  }
  if (res.status !== 0) {
    throw new Error(`aws s3 sync 退出码 ${res.status}`);
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const srcRoot = resolve(import.meta.dirname, '../public/campaigns');
  const tempRoot = opts.stageDir ? null : mkdtempSync(join(tmpdir(), 'arena-r2-stage-'));
  const stageRoot = opts.stageDir ? resolve(opts.stageDir) : tempRoot!;

  try {
    const { summary } = stageCampaigns(srcRoot, stageRoot, opts);
    const total = dirStats(join(stageRoot, 'campaigns'));
    console.log('已整理待同步战役产物：');
    for (const line of summary) console.log(line);
    console.log(`合计：${(total.bytes / 1024 / 1024).toFixed(2)} MB（${total.files} 个文件）`);
    if (opts.stageDir) console.log(`Staging 目录：${stageRoot}`);

    if (opts.dryRun) {
      console.log('\n[dry-run] 未执行上传。');
      return;
    }

    if (!opts.bucket || !opts.endpoint) {
      if (opts.stageDir) {
        console.log('\n未提供 --bucket / --endpoint，已完成本地 staging 目录整理。');
        return;
      }
      throw new Error('上传到 R2 需要提供 --bucket <name> 与 --endpoint <url>（或环境变量 R2_BUCKET / R2_ENDPOINT）。');
    }

    if (!opts.useAwsCli) {
      await uploadNative(stageRoot, opts);
      return;
    }

    const common = ['s3', 'sync', join(stageRoot, 'campaigns'), `s3://${opts.bucket}/campaigns`, '--endpoint-url', opts.endpoint];
    if (opts.deleteRemote) common.push('--delete');

    console.log('\n[1/2] 同步不可变版本资产（长缓存 1 年）...');
    runAwsSync([
      ...common,
      '--exclude', 'index.json',
      '--exclude', '*/versions.json',
      '--exclude', '*/art.json',
      '--cache-control', 'public, max-age=31536000, immutable',
    ]);

    console.log('\n[2/2] 同步索引与清单文件（短缓存 60 秒）...');
    runAwsSync([
      ...common,
      '--exclude', '*',
      '--include', 'index.json',
      '--include', '*/versions.json',
      '--include', '*/art.json',
      '--cache-control', 'public, max-age=60',
    ]);

    console.log('\n✓ R2 同步完成。');
  } finally {
    if (tempRoot) rmSync(tempRoot, { recursive: true, force: true });
  }
}

await main();
