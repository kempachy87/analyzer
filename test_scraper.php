<?php
require __DIR__ . '/TwitterScraper.php';

$scraper = new TwitterScraper();
$result  = $scraper->fetchProfile('elonmusk');

echo "Tweets encontrados: " . count($result['tweets']) . "\n";
if (!empty($result['error'])) {
    echo "Error: " . $result['error'] . "\n";
}
if (!empty($result['tweets'])) {
    print_r($result['tweets'][0]);
}