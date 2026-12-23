using System.Text.Json;
using System.Text.Json.Serialization;

namespace EventHorizon.Core;

public static class Json
{
    /// <summary>One set of rules for everything that crosses between the processes and the interface.</summary>
    public static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web) { DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull, Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    public static string Write<T>(T value) => JsonSerializer.Serialize(value, Options);
}
