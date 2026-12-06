<#
  Busca global por "Lucro Líquido Real" e variantes no repositório do DoceGestão.
  SOMENTE LEITURA: não altera nenhum arquivo.

  Uso (PowerShell, na raiz do projeto):
      .\buscar_lucro_liquido_real.ps1
      .\buscar_lucro_liquido_real.ps1 -Raiz "C:\caminho\do\projeto"
#>
param([string]$Raiz = (Get-Location).Path)

$ignorar = '\\(node_modules|\.git|\.expo|dist|build|android|ios)\\'
$extensoes = '*.ts','*.tsx','*.js','*.jsx','*.json','*.sql','*.md','*.txt','*.csv','*.html'

# Grupo A = expressões que DEVEM sumir das partes ativas. Grupo B = variantes para REVISAR.
$grupos = [ordered]@{
  'A: Lucro Líquido Real'          = 'lucro\s+l[ií]quido\s+real'
  'A: lucro_liquido_real / camel'  = 'lucro_?liquido_?real|lucroLiquidoReal|lucro_?real\b'
  'A: "lucro real"'                = 'lucro\s+real\b'
  'B: Lucro Líquido (revisar; frases que AFIRMAM lucro efetivo/verdadeiro/exato devem virar Lucro Estimado)' = 'lucro\s+l[ií]quido'
  'B: lucro_liquido / lucroLiquido (identificador)' = 'lucro_liquido|lucroLiquido|margem_liquida|margemLiquida'
  'B: "Lucro" solto em texto de tela (revisar)' = '>\s*lucro\b|''[^'']*\blucro\b[^'']*'''
}

$arquivos = Get-ChildItem -Path $Raiz -Recurse -File -Include $extensoes -ErrorAction SilentlyContinue |
            Where-Object { $_.FullName -notmatch $ignorar }

$resultado = foreach ($g in $grupos.GetEnumerator()) {
  foreach ($m in ($arquivos | Select-String -Pattern $g.Value -AllMatches -ErrorAction SilentlyContinue)) {
    $rel = $m.Path.Substring($Raiz.Length).TrimStart('\')
    [pscustomobject]@{
      Grupo   = $g.Key
      Arquivo = $rel
      Linha   = $m.LineNumber
      Tipo    = if ($rel -match '(^|\\)migrations\\') { 'MIGRATION HISTORICA (nao editar)' }
                elseif ($rel -match '\.(md|txt|csv)$') { 'documentacao' }
                elseif ($rel -match '\.sql$') { 'sql' } else { 'codigo' }
      Texto   = $m.Line.Trim()
    }
  }
}

if (-not $resultado) { Write-Host "Nenhuma ocorrência encontrada em $Raiz." -ForegroundColor Green; return }
$resultado | Sort-Object Grupo, Arquivo, Linha | Format-Table Grupo, Tipo, Arquivo, Linha, Texto -AutoSize -Wrap
$csv = Join-Path $Raiz 'ocorrencias_lucro.csv'
$resultado | Sort-Object Grupo, Arquivo, Linha | Export-Csv -Path $csv -NoTypeInformation -Encoding UTF8
Write-Host "`nTotal: $($resultado.Count) ocorrências. Relatório salvo em: $csv" -ForegroundColor Cyan
Write-Host "Grupo A deve ser zero nas partes ativas. Grupo B é só para você revisar (nomes de colunas do banco como lucro_liquido não devem ser renomeados sem analisar os consumidores)."
