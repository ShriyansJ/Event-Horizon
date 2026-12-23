# Signing the installer

Windows warns about an unknown publisher until the app and its installer are signed with a certificate that Windows trusts. The build is ready for one. Without it, everything is made the same way and stays unsigned.

## 1. Get a certificate

A certificate costs money and needs proof of who you are, so only the publisher can get one. The usual ways:

- **Azure Artifact Signing** (it used to be called Trusted Signing): a monthly fee. The key stays with Microsoft, and it also works from GitHub Actions. Not every country is covered for individuals.
- **A code signing certificate from a certificate authority**, for one to three years. The key comes on a USB token or stays in their cloud.
- **SignPath Foundation** signs open source projects free of charge, if the project is accepted.

A certificate you make yourself does not help: other PCs do not trust it. And a new certificate can still show the SmartScreen warning at first, until enough people have installed the app.

## 2. Tell the build how to sign

Put the command that signs one file in `EVENT_HORIZON_SIGN`. `$f` stands for the file and `$q` for a quotation mark. With `signtool` from the Windows SDK:

```powershell
$env:EVENT_HORIZON_SIGN = 'signtool.exe sign /n $qYour Name$q /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 $f'
dotnet build installer
```

Use the time server your certificate's issuer recommends. The timestamp keeps the signature valid after the certificate has run out.

The build signs `EventHorizon.exe` and its two libraries, then the uninstaller and the installer itself. If signing fails, the build stops, so an unsigned installer is never mistaken for a signed one.

## 3. Check it

```powershell
Get-AuthenticodeSignature 'dist\Event Horizon Setup.exe', 'dist\app\EventHorizon.exe' | Format-List Path, Status, SignerCertificate
```

Both should say `Valid`. After that, take the sentence about the missing signature out of the README.

Never put a certificate, its password or a token in this repository.
