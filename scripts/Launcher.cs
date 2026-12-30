using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("Paper Lab")]
[assembly: AssemblyDescription("Paper Lab · 本地 LaTeX 写作与审阅工作台")]
[assembly: AssemblyProduct("Paper Lab")]
[assembly: AssemblyCompany("Paper Lab")]
[assembly: AssemblyVersion("1.3.0.0")]
[assembly: AssemblyFileVersion("1.3.0.0")]

internal static class Launcher {
    private const string App=@"resources\app\";
    private const string Cache=App+@"runtime\texcache\";
    private const string Mapping=Cache+@"bundles\hashes\https,58,,47,,47,relay.fullyjustified.net,47,default_bundle_v33.tar";
    private static readonly StringComparer Names=StringComparer.OrdinalIgnoreCase;
    private static readonly char[] Invalid=Path.GetInvalidFileNameChars();
    private static bool Reserved(string part){
        int dot=part.IndexOf('.');
        string stem=(dot<0?part:part.Substring(0,dot)).TrimEnd(' ');
        if(Names.Equals(stem,"CON")||Names.Equals(stem,"PRN")||Names.Equals(stem,"AUX")||
           Names.Equals(stem,"NUL")||Names.Equals(stem,"CONIN$")||Names.Equals(stem,"CONOUT$"))return true;
        return stem.Length==4&&"0123456789¹²³".IndexOf(stem[3])>=0&&
            (stem.StartsWith("COM",StringComparison.OrdinalIgnoreCase)||stem.StartsWith("LPT",StringComparison.OrdinalIgnoreCase));
    }
    private static string Localized(string zh,string en){
        return Thread.CurrentThread.CurrentUICulture.TwoLetterISOLanguageName=="zh"?zh:en;
    }
    private static string PreparingText(){
        return Localized("正在校验并展开本地编译器和桌面程序。","Verifying and unpacking Paper Lab and its LaTeX compiler.");
    }
    private static string FailureText(string detail){
        return Localized("Paper Lab 无法启动。","Paper Lab could not start.")+"\n\n"+detail+"\n\n"+
            Localized("请检查系统盘剩余空间，或解压 ZIP 后启动其中的 Paper Lab.exe。",
                "Check the free space on your system drive, or extract the ZIP and run Paper Lab.exe from the extracted folder.");
    }
    private static InvalidDataException BadPath(){
        return new InvalidDataException(Localized("安装包内路径无效。","The installation package contains an invalid path."));
    }
    private static InvalidDataException Incomplete(){
        return new InvalidDataException(Localized("安装包不完整，请重新下载。","The installation package is incomplete or damaged. Please download it again."));
    }

    // 先检查每段原始名称 避免Windows自动消除相对路径和尾部空格
    private static string Relative(string name){
        if(String.IsNullOrEmpty(name))throw BadPath();
        name=name.Replace('/',Path.DirectorySeparatorChar);
        foreach(string part in name.Split(Path.DirectorySeparatorChar)){
            if(part.Length==0||part.Length>255||part.EndsWith(".",StringComparison.Ordinal)||
               part.EndsWith(" ",StringComparison.Ordinal)||part.IndexOfAny(Invalid)>=0||Reserved(part))throw BadPath();
        }
        return name;
    }
    private static string Child(string parent,string name){
        string root=Path.GetFullPath(parent).TrimEnd(Path.DirectorySeparatorChar)+Path.DirectorySeparatorChar;
        string full=Path.GetFullPath(Path.Combine(root,Relative(name)));
        if(!full.StartsWith(root,StringComparison.OrdinalIgnoreCase)||full.Length<=root.Length)throw BadPath();
        return full;
    }
    private static bool PlainDirectory(string path){
        return (File.GetAttributes(path)&(FileAttributes.Directory|FileAttributes.ReparsePoint))==FileAttributes.Directory;
    }
    private static string Digest(Stream stream){
        using(SHA256 sha=new SHA256CryptoServiceProvider())
            return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-","").ToLowerInvariant();
    }
    // 索引只用于核对已安装文件 目录和写入路径始终由校验过的ZIP生成
    private sealed class FileRecord {
        internal long Length;
        internal string Hash;
        internal bool SameContent(FileInfo file){
            using(Stream actual=file.OpenRead())return Digest(actual)==Hash;
        }
    }
    private sealed class Catalog {
        internal readonly Dictionary<string,FileRecord> Files=new Dictionary<string,FileRecord>(Names);
        internal readonly HashSet<string> Folders=new HashSet<string>(Names);
        internal void Add(string name,FileRecord file){
            if(Names.Equals(name,"ready.txt")||Files.ContainsKey(name))throw Incomplete();
            Files.Add(name,file);
            for(int i=name.LastIndexOf('\\');i>0;i=name.LastIndexOf('\\',i-1))
                if(!Folders.Add(name.Substring(0,i)))break;
        }
        internal static Catalog Read(Stream stream){
            Catalog table=new Catalog();
            using(StreamReader r=new StreamReader(stream,new UTF8Encoding(false,true))){
                string line;
                while((line=r.ReadLine())!=null){
                    if(line.Length<68||line[64]!='\t')throw Incomplete();
                    int tab=line.IndexOf('\t',65);
                    long size;
                    if(tab<66||tab==line.Length-1||!Int64.TryParse(line.Substring(65,tab-65),out size)||size<0)throw Incomplete();
                    for(int i=0;i<64;i++)if(!((line[i]>='0'&&line[i]<='9')||(line[i]>='a'&&line[i]<='f')))throw Incomplete();
                    string name=line.Substring(tab+1).Replace('/','\\');
                    table.Add(name,new FileRecord(){Length=size,Hash=line.Substring(0,64)});
                }
            }
            if(!table.Files.ContainsKey("Paper Lab.exe")||!table.Files.ContainsKey(App+@"desktop\main.cjs")||
                !table.Files.ContainsKey(App+@"dist\index.html")||!table.Files.ContainsKey(Mapping))throw Incomplete();
            return table;
        }
    }
    private sealed class Payload {
        internal readonly Dictionary<string,ZipArchiveEntry> Files=new Dictionary<string,ZipArchiveEntry>(Names);
        internal readonly HashSet<string> Folders=new HashSet<string>(Names);
        internal readonly long Total;
        internal Payload(ZipArchive archive){
            HashSet<string> explicitNames=new HashSet<string>(Names);
            foreach(ZipArchiveEntry e in archive.Entries){
                string raw=e.FullName;
                bool dir=raw.EndsWith("/",StringComparison.Ordinal)||raw.EndsWith(@"\",StringComparison.Ordinal);
                string name=Relative(dir?raw.Substring(0,raw.Length-1):raw);
                if(Names.Equals(name,"ready.txt")||!explicitNames.Add(name))throw BadPath();
                if(dir){
                    if(e.Length!=0)throw BadPath();
                    Folders.Add(name);
                }else{
                    Files.Add(name,e);
                    Total=checked(Total+e.Length);
                }
                for(string p=Path.GetDirectoryName(name);!String.IsNullOrEmpty(p);p=Path.GetDirectoryName(p))
                    if(!Folders.Add(p))break;
            }
            foreach(string dir in Folders)if(Files.ContainsKey(dir)||Names.Equals(dir,"ready.txt"))throw BadPath();
            foreach(string f in new[]{"Paper Lab.exe","icudtl.dat","resources.pak",App+"package.json",
                    App+@"desktop\main.cjs",App+@"desktop\preload.cjs",App+@"desktop\workspace.mjs",
                    App+@"desktop\recovery.mjs",App+@"desktop\tex-runtime.mjs",App+@"core\dataScope.mjs",
                    App+@"core\patches.mjs",App+@"example\main.tex",App+@"runtime\tectonic.exe"})Require(f);
            string html=ReadSmall(App+@"dist\index.html",1048576);
            bool script=false;
            foreach(Match match in Regex.Matches(html,@"(?:src|href)=[""']\./(assets/[^""']+)[""']")){
                string asset=Relative(match.Groups[1].Value);
                Require(App+@"dist\"+asset);
                if(asset.EndsWith(".js",StringComparison.OrdinalIgnoreCase))script=true;
            }
            if(!script)throw Incomplete();
            string id=ReadSmall(Mapping,512).Trim();
            if(!Regex.IsMatch(id,@"\A[0-9a-f]{64}\z"))throw Incomplete();
            string bundle=Cache+@"bundles\data\"+id;
            string bundleMarker=bundle+@"\SHA256SUM";
            if(ReadSmall(bundleMarker,512).Trim()!=id)throw Incomplete();
            Require(bundle+".index");
            Require(Cache+@"formats\"+id+"-latex-33.fmt");
            foreach(string f in new[]{"article.cls","plain.bst","xeCJK.sty","FandolSong-Regular.otf","ec-lmr5.tfm","ec-lmr6.tfm","ec-lmr7.tfm"})
                Require(bundle+@"\"+f);
        }
        private ZipArchiveEntry Require(string name){
            ZipArchiveEntry e;
            if(!Files.TryGetValue(name,out e)||e.Length<=0)throw Incomplete();
            return e;
        }
        private string ReadSmall(string name,int max){
            ZipArchiveEntry e=Require(name);
            if(e.Length>max)throw Incomplete();
            using(StreamReader reader=new StreamReader(e.Open(),Encoding.UTF8))return reader.ReadToEnd();
        }
    }
    private static bool VerifyContent(string name){
        string ext=Path.GetExtension(name);
        return Names.Equals(name,Mapping)||name.EndsWith(@"\SHA256SUM",StringComparison.OrdinalIgnoreCase)||
            Names.Equals(name,App+"package.json")||Names.Equals(ext,".js")||Names.Equals(ext,".mjs")||
            Names.Equals(ext,".cjs")||Names.Equals(ext,".css")||Names.Equals(name,App+@"dist\index.html");
    }
    // 按目录批量读取文件属性 仅比对脚本和安装后修改过的文件内容
    private static bool Ready(string folder,Catalog table){
        try{
            if(!PlainDirectory(folder))return false;
            FileInfo marker=new FileInfo(Child(folder,"ready.txt"));
            if(!marker.Exists||(marker.Attributes&FileAttributes.ReparsePoint)!=0||marker.Length!=BuildInfo.Id.Length||
               File.ReadAllText(marker.FullName)!=BuildInfo.Id)return false;
            int files=0,dirs=0;
            Stack<string> pending=new Stack<string>();
            pending.Push("");
            while(pending.Count>0){
                string dir=pending.Pop();
                foreach(FileSystemInfo item in new DirectoryInfo(Path.Combine(folder,dir)).EnumerateFileSystemInfos()){
                    if((item.Attributes&FileAttributes.ReparsePoint)!=0)return false;
                    string name=Path.Combine(dir,item.Name);
                    if(Names.Equals(name,"ready.txt"))continue;
                    if((item.Attributes&FileAttributes.Directory)!=0){
                        if(!table.Folders.Contains(name)){
                            if(Directory.GetFileSystemEntries(item.FullName).Length!=0)return false;
                            continue;
                        }
                        pending.Push(name);
                        dirs++;
                    }else{
                        FileRecord entry;
                        if(!table.Files.TryGetValue(name,out entry)||((FileInfo)item).Length!=entry.Length)return false;
                        if((VerifyContent(name)||item.LastWriteTimeUtc>marker.LastWriteTimeUtc)&&
                            !entry.SameContent((FileInfo)item))return false;
                        files++;
                    }
                }
            }
            return files==table.Files.Count&&dirs==table.Folders.Count;
        }catch(IOException){return false;}
        catch(UnauthorizedAccessException){return false;}
    }

    private static void Extract(Payload payload,string temp,Action<int> progress){
        byte[] chunk=new byte[131072];
        long done=0;
        int previous=-1;
        foreach(string dir in payload.Folders){
            string path=Child(temp,dir);
            Directory.CreateDirectory(path);
            if(!PlainDirectory(path))throw BadPath();
        }
        foreach(KeyValuePair<string,ZipArchiveEntry> pair in payload.Files){
            string dest=Child(temp,pair.Key);
            if(!PlainDirectory(Path.GetDirectoryName(dest)))throw BadPath();
            using(Stream src=pair.Value.Open())
            using(FileStream file=new FileStream(dest,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                int n;
                while((n=src.Read(chunk,0,chunk.Length))>0){
                    if(n>pair.Value.Length-file.Length)throw Incomplete();
                    file.Write(chunk,0,n);
                    done+=n;
                    int percent=(int)(1000.0*done/payload.Total);
                    if(previous!=percent){previous=percent;progress(percent);}
                }
                if(file.Length!=pair.Value.Length)throw Incomplete();
            }
        }
    }

    // 验证旧目录后再选修复位置 任何旧文件均保留
    internal static string Prepare(string local,Stream stream,Action<int> progress){
        if(String.IsNullOrWhiteSpace(local)||stream==null||!stream.CanSeek)throw Incomplete();
        local=Path.GetFullPath(local).TrimEnd(Path.DirectorySeparatorChar);
        Directory.CreateDirectory(local);
        if(!PlainDirectory(local))throw BadPath();
        string prefix="v1-"+BuildInfo.Id;
        List<string> candidates=new List<string>();
        string repair=prefix+"-repair";
        foreach(string path in Directory.GetFileSystemEntries(local,prefix+"*")){
            string name=Path.GetFileName(path);
            int number;
            if(Names.Equals(name,prefix)||Names.Equals(name,repair)||
               (name.StartsWith(repair+"-",StringComparison.OrdinalIgnoreCase)&&
                Int32.TryParse(name.Substring(repair.Length+1),out number)&&number>=2&&Names.Equals(name,repair+"-"+number)))
                candidates.Add(path);
        }
        candidates.Sort((a,b)=>a.Length==b.Length?Names.Compare(b,a):b.Length.CompareTo(a.Length));
        Catalog table;
        using(Stream index=Assembly.GetExecutingAssembly().GetManifestResourceStream("PaperLab.index")){
            if(index==null)throw Incomplete();
            table=Catalog.Read(index);
        }
        foreach(string path in candidates)if(Ready(path,table))return path;
        return Install(local,stream,progress,prefix,candidates,table);
    }
    private static string Install(string local,Stream stream,Action<int> progress,string prefix,List<string> candidates,Catalog table){
        progress(0);
        stream.Position=0;
        if(!Names.Equals(Digest(stream),BuildInfo.ZipHash)||!BuildInfo.ZipHash.StartsWith(BuildInfo.Id,StringComparison.Ordinal))throw Incomplete();
        stream.Position=0;
        using(ZipArchive archive=new ZipArchive(stream,ZipArchiveMode.Read,true,Encoding.UTF8)){
            Payload payload=new Payload(archive);
            HashSet<string> occupied=new HashSet<string>(candidates,Names);
            string folder=Child(local,prefix);
            for(int i=1;occupied.Contains(folder);i++)
                folder=Child(local,prefix+"-repair"+(i==1?"":"-"+i));
            if(table.Files.Count!=payload.Files.Count)throw Incomplete();
            foreach(KeyValuePair<string,ZipArchiveEntry> pair in payload.Files){
                FileRecord expected;
                if(!table.Files.TryGetValue(pair.Key,out expected)||expected.Length!=pair.Value.Length)throw Incomplete();
            }
            string temp=Child(local,"stage-"+Guid.NewGuid().ToString("N").Substring(0,12));
            if(Directory.Exists(temp)||File.Exists(temp))throw BadPath();
            Directory.CreateDirectory(temp);
            if(!PlainDirectory(temp))throw BadPath();
            Extract(payload,temp,progress);
            using(FileStream marker=new FileStream(Child(temp,"ready.txt"),FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                byte[] id=Encoding.ASCII.GetBytes(BuildInfo.Id);
                marker.Write(id,0,id.Length);
            }
            if(!Ready(temp,table))throw Incomplete();
            // 文件刚写完时系统可能仍在扫描 只重试同一目录的原子改名
            for(int attempt=0;;attempt++){
                if(!PlainDirectory(local)||!PlainDirectory(temp))throw BadPath();
                try{Directory.Move(temp,folder);return folder;}
                catch(IOException){
                    if(Ready(folder,table))return folder;
                    if(attempt>=4||File.Exists(folder)||Directory.Exists(folder))throw;
                }catch(UnauthorizedAccessException){
                    if(attempt>=4)throw;
                }
                Thread.Sleep(30<<attempt);
            }
        }
    }

    private sealed class ProgressWindow : IDisposable {
        private Form window;
        private ProgressBar bar;
        private Bitmap logoImage;
        internal void Report(int value){
            if(window==null){
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                window=new Form(){Text="Paper Lab",StartPosition=FormStartPosition.CenterScreen,ClientSize=new Size(430,162),
                    FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,MinimizeBox=false,ControlBox=false,
                    AutoScaleMode=AutoScaleMode.Dpi,BackColor=Color.White,Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath)};
                using(Stream logo=Assembly.GetExecutingAssembly().GetManifestResourceStream("PaperLab.png"))
                using(Image source=Image.FromStream(logo))logoImage=new Bitmap(source);
                PictureBox headline=new PictureBox(){Location=new Point(28,23),Size=new Size(173,36),SizeMode=PictureBoxSizeMode.Zoom,Image=logoImage};
                Label detail=new Label(){Text=PreparingText(),Font=new Font(Localized("Microsoft YaHei UI","Segoe UI"),9),ForeColor=Color.FromArgb(82,99,124),Location=new Point(26,76),Size=new Size(381,30)};
                bar=new ProgressBar(){Location=new Point(28,116),Size=new Size(374,11),Maximum=1000,Style=ProgressBarStyle.Continuous};
                window.Controls.Add(headline);window.Controls.Add(detail);window.Controls.Add(bar);
                window.Show();
            }
            bar.Value=value;
            Application.DoEvents();
        }
        public void Dispose(){
            if(window!=null)window.Dispose();
            if(logoImage!=null)logoImage.Dispose();
        }
    }

    [STAThread]
    public static void Main(string[] args){
        try{
            string target=null;
            if(args.Length==1){
                target=Path.GetFullPath(args[0]).TrimEnd(Path.DirectorySeparatorChar,Path.AltDirectorySeparatorChar);
                if(target.Length<4||target.StartsWith(@"\\")||target.Contains("\"")||
                   !(Directory.Exists(target)||(File.Exists(target)&&
                    (target.EndsWith(".tex",StringComparison.OrdinalIgnoreCase)||target.EndsWith(".ltx",StringComparison.OrdinalIgnoreCase)))))
                    throw new IOException(Localized("请选择本机 LaTeX 项目目录或主文档。","Choose a local LaTeX project folder or a main .tex or .ltx file."));
            }
            string basePath=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if(String.IsNullOrWhiteSpace(basePath))throw new IOException(Localized("找不到本机应用数据目录。","Windows could not locate the local application data folder."));
            string local=Child(basePath,"Paper Lab");
            using(Mutex mutex=new Mutex(false,@"Local\PaperLab.Launch."+BuildInfo.Id)){
                try {if(!mutex.WaitOne(TimeSpan.FromMinutes(2)))throw new IOException(Localized("另一个窗口仍在准备程序，请稍后再试。","Another window is still setting up Paper Lab. Please try again shortly."));}
                catch(AbandonedMutexException){}
                try{
                    string folder;
                    using(Stream archive=Assembly.GetExecutingAssembly().GetManifestResourceStream("PaperLab.zip"))
                    using(ProgressWindow window=new ProgressWindow())folder=Prepare(local,archive,window.Report);
                    ProcessStartInfo info=new ProcessStartInfo(Child(folder,"Paper Lab.exe"));
                    info.WorkingDirectory=folder;
                    info.UseShellExecute=false;
                    if(target!=null)info.Arguments="\"--paperlab-open="+target+"\"";
                    Process.Start(info);
                }finally{mutex.ReleaseMutex();}
            }
        }catch(Exception ex){
            MessageBox.Show(FailureText(ex.Message),"Paper Lab",MessageBoxButtons.OK,MessageBoxIcon.Error);
        }
    }
}
