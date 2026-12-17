# Windows PowerShell 5.1. Jeder Aufruf besitzt genau den Baum eines Testservers.
param([string]$Node, [string]$Skript, [switch]$Prueflauf)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

public static class Probenjob {
    [DllImport("kernel32.dll", SetLastError=true)]
    public static extern SafeFileHandle CreateJobObject(IntPtr attributes, string name);
    [DllImport("kernel32.dll", SetLastError=true)]
    public static extern bool AssignProcessToJobObject(SafeFileHandle job, IntPtr process);
    // JOBOBJECT_EXTENDED_LIMIT_INFORMATION (Win32 und Win64).
    [StructLayout(LayoutKind.Sequential)]
    private struct BasicLimits {
        public long processTime, jobTime;
        public uint flags;
        public UIntPtr minWorkingSet, maxWorkingSet;
        public uint maxProcesses;
        public UIntPtr affinity;
        public uint priority, scheduling;
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct Limits {
        public BasicLimits basic;
        public ulong readOps, writeOps, otherOps, readBytes, writeBytes, otherBytes;
        public UIntPtr processMemory, jobMemory, peakProcessMemory, peakJobMemory;
    }
    [DllImport("kernel32.dll", SetLastError=true)]
    private static extern bool SetInformationJobObject(SafeFileHandle job, int kind, ref Limits limits, int size);
    public static void CloseKillsChildren(SafeFileHandle job) {
        var limits = new Limits();
        limits.basic.flags = 0x2000; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        if (!SetInformationJobObject(job, 9, ref limits, Marshal.SizeOf(typeof(Limits))))
            throw new Win32Exception();
    }
    [DllImport("kernel32.dll", SetLastError=true)]
    public static extern bool TerminateJobObject(SafeFileHandle job, uint code);
    [DllImport("kernel32.dll", SetLastError=true)]
    public static extern bool IsProcessInJob(IntPtr process, SafeFileHandle job, out bool member);
    [StructLayout(LayoutKind.Sequential)]
    public struct Accounting {
        public long user, kernel, periodUser, periodKernel;
        public uint faults, total, active, terminated;
    }
    [DllImport("kernel32.dll", SetLastError=true)]
    private static extern bool QueryInformationJobObject(SafeFileHandle job, int kind,
        out Accounting data, int size, IntPtr length);
    public static uint Active(SafeFileHandle job) {
        Accounting data;
        if (!QueryInformationJobObject(job, 1, out data, Marshal.SizeOf(typeof(Accounting)), IntPtr.Zero))
            throw new Win32Exception();
        return data.active;
    }
}
"@
function Stop-EngineProcess($Process, [int]$Wartezeit) {
    if ($Process.HasExited) { return }
    $pipe = New-Object IO.Pipes.NamedPipeClientStream('.', ("engine-ende-" + $Process.Id), 'Out')
    try {
        $pipe.Connect(1000)
    } catch [TimeoutException] {
        return
    } finally { $pipe.Dispose() }
    [void]$Process.WaitForExit($Wartezeit)
}

# Erste Zeile der Standardeingabe: Fenster-Schluessel der Probe oder leer. Der Job gibt ihn dem Server
# ueber dessen Standardeingabe weiter, wie eine Huelle. Nie als Argument oder Umgebung. Beim Prueflauf gibt es keine solche Zeile.
$schluessel = ''
if (!$Prueflauf) { $schluessel = [Console]::In.ReadLine() }
$job = [Probenjob]::CreateJobObject([IntPtr]::Zero, $null)
if ($job.IsInvalid) { throw 'CreateJobObject' }
$server = New-Object Diagnostics.Process
$server.StartInfo.FileName = $Node
# Erst nach der Jobzuordnung darf Node das Skript laden und Kinder starten.
$start = Join-Path $PSScriptRoot 'probenstart.mjs'
if ($Prueflauf) { $Skript = '--prueflauf' }
$server.StartInfo.Arguments = '"' + $start + '" "' + $Skript + '"'
$server.StartInfo.UseShellExecute = $false
$server.StartInfo.RedirectStandardInput = $true
try {
    [Probenjob]::CloseKillsChildren($job)
    if (!$server.Start()) { throw 'Node-Start fehlgeschlagen' }
    if (![Probenjob]::AssignProcessToJobObject($job, $server.Handle)) {
        $server.Kill()
        $server.WaitForExit()
        throw 'AssignProcessToJobObject'
    }
    $server.StandardInput.WriteLine('1')
    if ($schluessel) { $server.StandardInput.WriteLine($schluessel) }
    $server.StandardInput.Close()
    if ($Prueflauf) {
        $server.WaitForExit()
        $ergebnis = $server.ExitCode
    } else {
        # EOF kommt auch, wenn der Testprozess vor seinem Abschluss-Hook stirbt.
        $dienstNr = [Console]::In.ReadLine()
        Stop-EngineProcess $server 6000
        # Ein Dienst mit offenem Zug arbeitet nach dem Ende des Servers weiter. Bei einer Probe
        # bekommt auch er seine Ende-Nachricht. Die Nummer aus dem Testlog ist nur ein Hinweis.
        if ($dienstNr -match '^[1-9][0-9]*$' -and [Probenjob]::Active($job) -gt 0) {
            $dienst = Get-Process -Id ([int]$dienstNr) -ErrorAction SilentlyContinue
            if ($dienst) {
                try {
                    $mitglied = $false
                    if (!$dienst.HasExited -and [Probenjob]::IsProcessInJob($dienst.Handle, $job, [ref]$mitglied) -and $mitglied) {
                        Stop-EngineProcess $dienst 4000
                    }
                } finally { $dienst.Dispose() }
            }
        }
    }
} finally {
    try {
        if ([Probenjob]::Active($job) -gt 0) {
            if (![Probenjob]::TerminateJobObject($job, 1)) { throw 'TerminateJobObject' }
            $frist = [Diagnostics.Stopwatch]::StartNew()
            while ([Probenjob]::Active($job) -gt 0) {
                if ($frist.Elapsed.TotalSeconds -ge 10) { throw 'Prozessbaum lebt noch' }
                Start-Sleep -Milliseconds 25
            }
        }
    } finally { $job.Dispose(); $server.Dispose() }
}

if ($Prueflauf) { exit $ergebnis }
