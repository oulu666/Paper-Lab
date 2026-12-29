// Test subprocess only. It does not contact a model or access any accounts.
using System;
using System.IO;
using System.Text;
class FixtureCli {
  static int Main(string[] args){
    Console.InputEncoding = new UTF8Encoding(false);
    Console.OutputEncoding = new UTF8Encoding(false);
    string command=String.Join(" ",args), input=Console.In.ReadToEnd();
    if(!File.Exists("schema.json")||!File.ReadAllText("schema.json").Contains("oldText")||!input.Contains("We utilize a model."))return 2;
    if(Directory.GetFiles(".","*.tex").Length!=0)return 3;
    bool codex=command.StartsWith("exec ");
    if(command.Contains("fail-fixture")){Console.Error.WriteLine("fixture provider failed");return 4;}
    if(command.Contains("with-image")&&!File.Exists("selection.png"))return 5;
    if(command.Contains("no-image")&&File.Exists("selection.png"))return 6;
    string json="{\"summary\":\"Fixture reply\",\"items\":[{\"file\":\"main.tex\",\"line\":2,\"tier\":3,\"title\":\"Edit\",\"why\":\"Clarity\",\"oldText\":\"utilize\",\"newText\":\"use\"}]}";
    if(codex){
      if(!command.Contains("--sandbox read-only")||!command.Contains("--output-last-message reply.json"))return 7;
      Console.Error.WriteLine("model: fixture-codex-resolved");
      File.WriteAllText("reply.json",json,new UTF8Encoding(false));
    }else{
      if(!command.Contains("--input-format stream-json")||!command.Contains("--json-schema schema.json")||!input.Contains("\"event\":\"user\""))return 8;
      Console.WriteLine("{\"event\":\"init\"}");
      Console.WriteLine("{\"event\":\"result\",\"result\":{\"status\":\"SUCCESS\",\"structured_output\":"+json+"}}");
    }
    return 0;
  }
}
