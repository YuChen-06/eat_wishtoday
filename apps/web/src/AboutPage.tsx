import { Link } from 'react-router';
import { ArrowLeft, BookOpen, CodeXml, Star } from 'lucide-react';
import { LICENSE_URL, README_URL, REPOSITORY_URL, STAR_URL, UPSTREAM_URL } from './features/settings/links';
import { SettingsRow } from './features/settings/SettingsRow';
import './features/settings/settings.css';

function readBuildRevision(): string {
  try {
    const value = document.querySelector('meta[name="build-revision"]')?.getAttribute('content')?.trim();
    return value && value !== '__EAT_BUILD_REVISION__' ? value : 'local';
  } catch { return 'local'; }
}

export function AboutPage() {
  const revision = readBuildRevision();
  return <div className="about-page">
    <Link to="/settings" className="about-back" aria-label="返回设置"><ArrowLeft size={18} aria-hidden="true"/>设置</Link>
    <div className="page-heading"><h1>关于</h1></div>
    <section className="about-section">
      <h2>今天吃什么</h2>
      <p>一个无需账号的校园食堂决策工具：随机帮你选一餐，也能查看菜单、记录吃过的饭。</p>
    </section>
    <section className="about-section">
      <h2>菜单数据</h2>
      <p>菜单、价格和供应时间来自学校与食堂的公开信息及人工整理，可能随时调整，请以现场为准。</p>
    </section>
    <section className="about-section">
      <h2>隐私与本机数据</h2>
      <p>无需登录。用餐记录、外观和偏好只保存在此设备，不会上传服务器。浏览器在存储空间紧张时可能清理这些数据，菜单可以重新获取，重要记录请在设置中导出备份。</p>
    </section>
    <div className="settings-group">
      <SettingsRow icon={<BookOpen size={20}/>} label="使用说明" href={README_URL}/>
      <SettingsRow icon={<CodeXml size={20}/>} label="项目源码" href={REPOSITORY_URL}/>
      <SettingsRow icon={<Star size={20}/>} label="GitHub Star" href={STAR_URL}/>
    </div>
    <footer className="about-footer">
      <p><a href={LICENSE_URL} target="_blank" rel="noopener noreferrer">MIT 许可</a> · 基于 <a href={UPSTREAM_URL} target="_blank" rel="noopener noreferrer">Bistu-OSSDT-2026/eat-what-today</a> 原项目</p>
      <p className="about-version">构建 <code>{revision}</code></p>
    </footer>
  </div>;
}
