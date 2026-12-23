using System.Collections.Frozen;

namespace EventHorizon.Core.Classify;

/// <summary>The seven kinds of thing the app tells apart. The order is part of the saved index and of the interface.</summary>
public enum Category : byte { Games, Video, Apps, Image, Archive, Document, Other }

public static class FileTypes
{
    static readonly FrozenDictionary<string, Category> ByExtension = Map(
        (Category.Video, "mp4 mkv mov avi wmv webm m4v flv mpg mpeg ts m2ts mts 3gp vob ogv braw r3d mxf prores"),
        (Category.Image, "png jpg jpeg webp gif bmp tif tiff heic heif avif svg ico psd psb ai raw cr2 cr3 nef arw dng orf rw2 raf xcf kra clip exr hdr indd afphoto"),
        (Category.Document, "pdf doc docx docm dot dotx xls xlsx xlsm xlsb csv ppt pptx pptm pps ppsx txt rtf md odt ods odp epub mobi azw3 one onepkg pages numbers key tex xps vsdx pub log"),
        (Category.Archive, "zip rar 7z tar gz tgz bz2 xz zst cab iso img vhd vhdx vmdk vdi qcow2 wim esd dmg jar lz4 ova bak"),
        (Category.Apps, "exe msi msix msixbundle appx appxbundle dll sys apk xapk deb rpm"),
        (Category.Games, "pak vpk uasset ucas utoc rpa unity3d gcf bsa ba2 rom nes sfc smc gba nds 3ds cia nsp xci gcm wbfs rvz mcworld mcpack"));

    static readonly FrozenSet<string> Audio = "mp3 wav flac aac m4a ogg opus wma aif aiff mid flp als".Split(' ').ToFrozenSet(StringComparer.OrdinalIgnoreCase);

    static FrozenDictionary<string, Category> Map(params (Category, string)[] lists) =>
        lists.SelectMany(l => l.Item2.Split(' ').Select(e => KeyValuePair.Create(e, l.Item1))).ToFrozenDictionary(StringComparer.OrdinalIgnoreCase);

    public static Category Of(ReadOnlySpan<char> extension) =>
        ByExtension.GetAlternateLookup<ReadOnlySpan<char>>().TryGetValue(extension.TrimStart('.'), out var c) ? c : Category.Other;

    public static bool IsAudio(string extension) => Audio.Contains(extension.TrimStart('.'));

    public static IEnumerable<string> ExtensionsOf(Category c) => ByExtension.Where(e => e.Value == c).Select(e => e.Key);
}
